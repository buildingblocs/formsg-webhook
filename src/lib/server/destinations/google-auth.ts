import { createSign } from 'node:crypto';
import { requestJson, type Fetch } from './http.ts';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Returns a function that supplies a service account token, reusing it until it nears expiry. */
export function googleToken(email: string, privateKey: string, fetchFn: Fetch = fetch) {
	let cached: { token: string; until: number } | undefined;
	return async (): Promise<string> => {
		if (cached && cached.until > Date.now()) return cached.token;
		const now = Math.floor(Date.now() / 1000);
		const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
			iss: email,
			scope: 'https://www.googleapis.com/auth/spreadsheets',
			aud: TOKEN_URL,
			iat: now,
			exp: now + 3600
		})}`;
		const signature = createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url');
		const result = await requestJson<{ access_token: string; expires_in: number }>(
			fetchFn,
			TOKEN_URL,
			{
				method: 'POST',
				body: new URLSearchParams({
					grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
					assertion: `${unsigned}.${signature}`
				})
			},
			() => 'Google did not accept the app’s service account. Check its email and private key.'
		);
		cached = { token: result.access_token, until: Date.now() + (result.expires_in - 300) * 1000 };
		return cached.token;
	};
}
