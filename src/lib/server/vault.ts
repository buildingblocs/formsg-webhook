import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/** Encrypts secrets at rest. `context` ties a sealed value to its owner, so it cannot be moved. */
export class Vault {
	#key: Buffer;

	constructor(masterKey: string) {
		const key = Buffer.from(masterKey, 'base64');
		if (key.length !== 32) throw new Error('MASTER_KEY must be 32 bytes, encoded as base64.');
		this.#key = key;
	}

	seal(text: string, context: string): string {
		const iv = randomBytes(12);
		const cipher = createCipheriv('aes-256-gcm', this.#key, iv).setAAD(Buffer.from(context));
		const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
		return ['v1', iv, cipher.getAuthTag(), body]
			.map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
			.join('.');
	}

	open(sealed: string, context: string): string {
		const [version, iv, tag, body] = sealed.split('.');
		if (version !== 'v1') throw new Error('Unknown sealed format');
		const decipher = createDecipheriv('aes-256-gcm', this.#key, Buffer.from(iv, 'base64url'), {
			authTagLength: 16
		})
			.setAAD(Buffer.from(context))
			.setAuthTag(Buffer.from(tag, 'base64url'));
		return Buffer.concat([
			decipher.update(Buffer.from(body, 'base64url')),
			decipher.final()
		]).toString('utf8');
	}
}
