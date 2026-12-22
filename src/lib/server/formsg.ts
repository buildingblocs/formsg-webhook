import formsgSdk from '@opengovsg/formsg-sdk';
import { columnsFromLegacy, columnsFromV4, type Column } from './answers.ts';

/** `development` is what self-hosted FormSG uses. Its signing key is public. */
export type FormsgMode = 'production' | 'development';

/** The request did not come from FormSG, or is not for this form. */
export class RejectedError extends Error {}
/** The submission is genuine but its secret key does not open it. */
export class DecryptError extends Error {}

type WebhookData = {
	formId: string;
	submissionId: string;
	version: number;
	created?: string;
	encryptedContent: string;
	encryptedSubmissionSecretKey?: string;
	formFields?: Parameters<typeof columnsFromV4>[1];
	paymentContent?: Record<string, unknown>;
	workflowContent?: { workflowStep?: number };
};

const sdks = new Map<FormsgMode, ReturnType<typeof formsgSdk>>();
function sdk(mode: FormsgMode) {
	let found = sdks.get(mode);
	if (!found) sdks.set(mode, (found = formsgSdk({ mode })));
	return found;
}

function parse(rawBody: string): WebhookData {
	let data: WebhookData | undefined;
	try {
		data = JSON.parse(rawBody)?.data;
	} catch {
		// Falls through to the shape check.
	}
	if (
		typeof data?.submissionId !== 'string' ||
		typeof data.formId !== 'string' ||
		typeof data.encryptedContent !== 'string'
	) {
		throw new RejectedError('The request body is not a FormSG submission.');
	}
	return data;
}

/**
 * Checks that FormSG sent this request, for this form.
 * The signature covers the address and IDs but not the body, so the IDs must match too.
 */
export function verifyWebhook(request: {
	header: string | null;
	uri: string;
	rawBody: string;
	formsgId: string;
	mode: FormsgMode;
}): { submissionId: string; step: number } {
	if (!request.header) throw new RejectedError('The FormSG signature is missing.');
	try {
		sdk(request.mode).webhooks.authenticate(request.header, request.uri);
	} catch {
		throw new RejectedError('The FormSG signature is not valid.');
	}
	// Split exactly as the SDK does, so both read the same IDs.
	const signed = Object.fromEntries(
		request.header.split(',').map((part) => {
			const at = part.indexOf('=');
			return [part.slice(0, at), part.slice(at + 1)];
		})
	);
	const data = parse(request.rawBody);
	if (signed.s !== data.submissionId || signed.f !== data.formId) {
		throw new RejectedError('The signature is for a different submission.');
	}
	if (data.formId !== request.formsgId) {
		throw new RejectedError('This submission is from a different form.');
	}
	const step = data.workflowContent?.workflowStep;
	return {
		submissionId: data.submissionId,
		step: Number.isInteger(step) && step! >= 0 ? step! : 0
	};
}

const singaporeTime = new Intl.DateTimeFormat('sv-SE', {
	timeZone: 'Asia/Singapore',
	dateStyle: 'short',
	timeStyle: 'medium'
});

function submittedAt(created: string | undefined): string {
	const date = new Date(created ?? NaN);
	return Number.isNaN(date.getTime()) ? (created ?? '') : singaporeTime.format(date);
}

const PAYMENT_LABELS: Record<string, string> = {
	status: 'Payment status',
	payer: 'Payer',
	amount: 'Payment amount',
	productService: 'Product or service',
	dateTime: 'Payment time',
	transactionFee: 'Transaction fee',
	paymentIntent: 'Payment ID',
	url: 'Proof of payment'
};

export function readSubmission(rawBody: string, secretKey: string, mode: FormsgMode): Column[] {
	const data = parse(rawBody);
	const { crypto, cryptoV4 } = sdk(mode);

	let answers: Column[];
	let verified: Record<string, unknown> | undefined;
	if (data.encryptedSubmissionSecretKey) {
		const opened = cryptoV4.decrypt(secretKey, data as Parameters<typeof cryptoV4.decrypt>[1]);
		if (!opened) throw new DecryptError();
		answers = columnsFromV4(opened.responses, data.formFields);
		verified = opened.verified;
	} else {
		const opened = crypto.decrypt(secretKey, data);
		if (!opened) throw new DecryptError();
		answers = columnsFromLegacy(opened.responses);
		verified = opened.verified;
	}

	return [
		{ key: 'submitted', label: 'Submitted (SGT)', value: submittedAt(data.created) },
		...answers,
		...Object.entries(verified ?? {}).map(([name, value]) => ({
			key: `verified:${name}`,
			label: `Verified ${name}`,
			value: String(value ?? '')
		})),
		...Object.entries(PAYMENT_LABELS)
			.filter(([name]) => data.paymentContent?.[name] !== undefined)
			.map(([name, label]) => ({
				key: `payment:${name}`,
				label,
				value: String(data.paymentContent![name] ?? '')
			}))
	];
}
