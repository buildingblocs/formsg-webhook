// Builds genuine FormSG webhooks for tests, signed with FormSG's public development key.
import formsgSdk from '@opengovsg/formsg-sdk';

const DEV_SIGNING_KEY =
	'HDBXpu+2/gu10bLHpy8HjpN89xbA6boH9GwibPGJA8BOXmB+zOUpxCP33/S5p8vBWlPokC7gLR0ca8urVwfMUQ==';
const sdk = formsgSdk({ mode: 'development', webhookSecretKey: DEV_SIGNING_KEY });

export const FORM_ID = '6a27d7a5e1b2c3d4e5f60710';
export const newKeypair = () => sdk.crypto.generate();

export function sign(uri: string, submissionId: string, formId = FORM_ID, epoch = Date.now()) {
	const signature = sdk.webhooks.generateSignature({ uri, submissionId, formId, epoch });
	return sdk.webhooks.constructHeader({ epoch, submissionId, formId, signature: signature as string });
}

export type V4Field = {
	fieldType: string;
	question: string;
	answer?: unknown;
	subFields?: Record<string, { question: string }>;
};

export function v4Body(
	publicKey: string,
	fields: Record<string, V4Field>,
	{ submissionId = 'sub-1', step = 0, ...extra }: Record<string, unknown> & { step?: number } = {}
): string {
	const responses = Object.fromEntries(
		Object.entries(fields)
			.filter(([, f]) => f.answer !== undefined)
			.reverse() // FormSG does not promise form order here.
			.map(([id, f]) => [id, { ...f, provenance: {} }])
	);
	const { encryptedContent, encryptedSubmissionSecretKey } = sdk.cryptoV4.encrypt(
		responses as never,
		publicKey
	);
	const formFields = Object.fromEntries(
		Object.entries(fields).map(([id, { question, fieldType, subFields }]) => [
			id,
			{ question, fieldType, subFields }
		])
	);
	return JSON.stringify({
		data: {
			formId: FORM_ID,
			submissionId,
			version: 4,
			created: '2026-10-01T03:00:00.000Z',
			encryptedContent,
			encryptedSubmissionSecretKey,
			formFields,
			paymentContent: {},
			workflowContent: { workflow: [], workflowStep: step, submittedSteps: [] },
			...extra
		}
	});
}

export function legacyBody(publicKey: string, fields: object[], extra: object = {}): string {
	return JSON.stringify({
		data: {
			formId: FORM_ID,
			submissionId: 'sub-1',
			version: 2.1,
			created: '2026-10-01T03:00:00.000Z',
			encryptedContent: sdk.crypto.encrypt(fields, publicKey),
			paymentContent: {},
			...extra
		}
	});
}

export const encryptVerified = (publicKey: string, values: object) =>
	sdk.crypto.encrypt(values, publicKey, DEV_SIGNING_KEY);
