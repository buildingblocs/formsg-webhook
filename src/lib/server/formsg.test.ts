import { describe, expect, it } from 'vitest';
import { DecryptError, readSubmission, RejectedError, verifyWebhook } from './formsg.ts';
import {
	encryptVerified,
	FORM_ID,
	legacyBody,
	newKeypair,
	sign,
	v4Body,
	type V4Field
} from './testing-formsg.ts';

const keys = newKeypair();
const uri = 'https://sync.example/hook/abc';
const body = v4Body(keys.publicKey, { a: { fieldType: 'textfield', question: 'Name' } });
const base = { uri, rawBody: body, formsgId: FORM_ID, mode: 'development' as const };

describe('verifyWebhook', () => {
	it('accepts a genuine request', () => {
		expect(verifyWebhook({ ...base, header: sign(uri, 'sub-1') })).toEqual({
			submissionId: 'sub-1',
			step: 0
		});
	});
	it('reads the workflow step', () => {
		const rawBody = v4Body(keys.publicKey, {}, { step: 2 });
		expect(verifyWebhook({ ...base, rawBody, header: sign(uri, 'sub-1') }).step).toBe(2);
	});
	it.each([
		['a missing signature', { header: null }],
		['a garbled signature', { header: 'nonsense' }],
		['a signature for another address', { header: sign(`${uri}x`, 'sub-1') }],
		['an old signature', { header: sign(uri, 'sub-1', FORM_ID, Date.now() - 6 * 60_000) }],
		['a signature for another submission', { header: sign(uri, 'sub-2') }],
		[
			'IDs smuggled in beside the signed ones',
			{ header: `${sign(uri, 'sub-2')}, s=sub-1` }
		],
		['a different form', { header: sign(uri, 'sub-1'), formsgId: 'other' }],
		['the wrong FormSG', { header: sign(uri, 'sub-1'), mode: 'production' as const }],
		['a body that is not a submission', { header: sign(uri, 'sub-1'), rawBody: '[]' }]
	])('refuses %s', (_, change) => {
		expect(() => verifyWebhook({ ...base, ...change })).toThrow(RejectedError);
	});
});

const v = (value: unknown) => ({ value });
const fields: Record<string, V4Field & { text: string }> = {
	z: { fieldType: 'textfield', question: 'Name', answer: v('Tan Ah Kow'), text: 'Tan Ah Kow' },
	num: { fieldType: 'number', question: 'Code', answer: v('0042'), text: '0042' },
	yes: { fieldType: 'yes_no', question: 'Coming?', answer: v('Yes'), text: 'Yes' },
	radio: {
		fieldType: 'radiobutton',
		question: 'Shirt',
		answer: { value: 'XXS', isOthersInput: true },
		text: 'Others: XXS'
	},
	check: {
		fieldType: 'checkbox',
		question: 'Likes',
		answer: { value: ['Sports', '!!FORMSG_INTERNAL_CHECKBOX_OTHERS_VALUE!!'], othersInput: 'Chess' },
		text: 'Sports, Others: Chess'
	},
	addr: {
		fieldType: 'address',
		question: 'Home',
		answer: {
			postalCode: v('570123'),
			blockNumber: v('12'),
			streetName: v('Bishan St 1'),
			buildingName: v(''),
			levelNumber: v('03'),
			unitNumber: v('45')
		},
		text: '12 Bishan St 1, #03-45, Singapore 570123'
	},
	table: {
		fieldType: 'table',
		question: 'Team',
		subFields: { n: { question: 'Name' }, g: { question: 'Age' } },
		answer: {
			r2: { rowNum: 1, value: { g: '17', n: 'Mei' } },
			r1: { rowNum: 0, value: { g: '18', n: 'Kow' } }
		},
		text: 'Name: Kow; Age: 18\nName: Mei; Age: 17'
	},
	file: {
		fieldType: 'attachment',
		question: 'CV',
		answer: { value: 'cv.pdf', hasBeenScanned: true },
		text: 'cv.pdf'
	},
	files: {
		fieldType: 'attachment',
		question: 'Photos',
		answer: {
			x: { order: 1, value: { filename: 'b.png', hasBeenScanned: true } },
			y: { order: 0, value: { filename: 'a.png', hasBeenScanned: true } }
		},
		text: 'a.png, b.png'
	},
	sig: {
		fieldType: 'signature',
		question: 'Sign',
		answer: { type: 'draw', value: [[[1, 2, 0.5]]] },
		text: 'Signed'
	},
	kids: {
		fieldType: 'children',
		question: 'Children',
		answer: { child0: { value: { childname: v('Ming') } } },
		text: 'childname: Ming'
	},
	blank: { fieldType: 'textfield', question: 'Diet', text: '' }
};

describe('readSubmission, current format', () => {
	it('turns every kind of answer into text, in form order, keeping blanks', () => {
		const raw = v4Body(keys.publicKey, {
			head: { fieldType: 'section', question: 'About you' },
			...fields
		});
		const [submitted, ...rest] = readSubmission(raw, keys.secretKey, 'development');
		expect(submitted.value).toBe('2026-10-01 11:00:00');
		expect(rest).toEqual(
			Object.entries(fields).map(([key, f]) => ({ key, label: f.question, value: f.text }))
		);
	});
	it('adds payment details', () => {
		const raw = v4Body(keys.publicKey, {}, { paymentContent: { amount: '10.00', type: 'x' } });
		expect(readSubmission(raw, keys.secretKey, 'development').slice(1)).toEqual([
			{ key: 'payment:amount', label: 'Payment amount', value: '10.00' }
		]);
	});
	it('fails clearly with the wrong key', () => {
		expect(() => readSubmission(body, newKeypair().secretKey, 'development')).toThrow(DecryptError);
	});
});

describe('readSubmission, legacy format', () => {
	const f = (_id: string, fieldType: string, rest: object) => ({
		_id,
		question: _id.toUpperCase(),
		fieldType,
		...rest
	});
	it('reads every shape and skips headings', () => {
		const raw = legacyBody(keys.publicKey, [
			f('h', 'section', { answer: '', isHeader: true }),
			f('a', 'textfield', { answer: 'hi' }),
			f('b', 'checkbox', { answerArray: ['x', 'Others: y'] }),
			f('c', 'table', { answerArray: [['1', '2'], ['3', '4']] }),
			f('d', 'address', { answerArray: ['12', 'Bishan St 1', '', '03', '45', '570123'] }),
			f('e', 'checkbox', { answerArray: [] })
		]);
		const columns = readSubmission(raw, keys.secretKey, 'development').slice(1);
		expect(columns.map((c) => [c.key, c.value])).toEqual([
			['a', 'hi'],
			['b', 'x, Others: y'],
			['c', '1; 2\n3; 4'],
			['d', '12 Bishan St 1, #03-45, Singapore 570123'],
			['e', '']
		]);
	});
	it('adds verified Singpass details', () => {
		const verifiedContent = encryptVerified(keys.publicKey, { uinFin: 'S1234567D' });
		const raw = legacyBody(keys.publicKey, [], { verifiedContent });
		expect(readSubmission(raw, keys.secretKey, 'development').at(-1)).toEqual({
			key: 'verified:uinFin',
			label: 'Verified uinFin',
			value: 'S1234567D'
		});
	});
});
