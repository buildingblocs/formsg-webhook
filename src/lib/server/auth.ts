import { createHash, randomBytes } from 'node:crypto';
import type { Identity } from './members.ts';

export type MicrosoftConfig = {
	tenantId: string;
	clientId: string;
	clientSecret: string;
	redirectUri: string;
};
/** Kept in a short-lived cookie between leaving for Microsoft and coming back. */
export type Handshake = { state: string; nonce: string; verifier: string };

export class SignInError extends Error {}

const random = () => randomBytes(32).toString('base64url');
const base = (tenantId: string) => `https://login.microsoftonline.com/${tenantId}`;

export function beginSignIn(config: MicrosoftConfig): { url: string; handshake: Handshake } {
	const handshake = { state: random(), nonce: random(), verifier: random() };
	const query = new URLSearchParams({
		client_id: config.clientId,
		response_type: 'code',
		redirect_uri: config.redirectUri,
		scope: 'openid profile email',
		state: handshake.state,
		nonce: handshake.nonce,
		code_challenge: createHash('sha256').update(handshake.verifier).digest('base64url'),
		code_challenge_method: 'S256',
		prompt: 'select_account'
	});
	return { url: `${base(config.tenantId)}/oauth2/v2.0/authorize?${query}`, handshake };
}

export async function finishSignIn(
	config: MicrosoftConfig,
	params: URLSearchParams,
	handshake: Handshake | null,
	fetchFn: typeof fetch = fetch
): Promise<Identity> {
	const code = params.get('code');
	if (!handshake || !code || params.get('state') !== handshake.state) {
		throw new SignInError('The sign-in was cancelled or took too long. Try again.');
	}
	const response = await fetchFn(`${base(config.tenantId)}/oauth2/v2.0/token`, {
		method: 'POST',
		body: new URLSearchParams({
			client_id: config.clientId,
			client_secret: config.clientSecret,
			grant_type: 'authorization_code',
			code,
			redirect_uri: config.redirectUri,
			code_verifier: handshake.verifier
		}),
		signal: AbortSignal.timeout(8000)
	}).catch(() => null);
	const token = response?.ok ? ((await response.json()) as { id_token?: string }) : null;
	if (!token?.id_token) throw new SignInError('Microsoft did not complete the sign-in. Try again.');
	return readIdentity(token.id_token, config, handshake.nonce);
}

/**
 * The token comes straight from Microsoft over TLS, which OpenID Connect accepts in place of
 * checking its signature (Core 3.1.3.7). Never pass a token that came through the browser.
 */
export function readIdentity(idToken: string, config: MicrosoftConfig, nonce: string): Identity {
	let claims: Record<string, unknown>;
	try {
		claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
	} catch {
		throw new SignInError('Microsoft sent a reply the app could not read.');
	}
	const valid =
		claims.aud === config.clientId &&
		claims.tid === config.tenantId &&
		claims.iss === `${base(config.tenantId)}/v2.0` &&
		claims.nonce === nonce &&
		Number(claims.exp) * 1000 > Date.now() &&
		typeof claims.oid === 'string';
	if (!valid) throw new SignInError('This Microsoft account is not from the right organisation.');
	// Only the organisation's admin can change this one. The `email` claim is not verified.
	const email = String(claims.preferred_username ?? '');
	return { oid: String(claims.oid), email, name: String(claims.name ?? email) };
}
