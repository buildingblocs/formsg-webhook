/** Turns decrypted answers into labelled text, one entry per question. */
export type Column = { key: string; label: string; value: string };

const OTHERS = '!!FORMSG_INTERNAL_CHECKBOX_OTHERS_VALUE!!';
const NOT_QUESTIONS = new Set(['section', 'statement', 'image']);

type Labels = Record<string, { question?: string } | undefined>;
type Meta = { question?: string; fieldType?: string; subFields?: Labels };
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string =>
	v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
/** `{ value: 'x' }` or a bare value. */
const inner = (v: unknown): string => str(isObj(v) && 'value' in v ? v.value : v);
const joined = (parts: string[], by: string) => parts.filter((p) => p.trim() !== '').join(by);

function address(p: Record<'block' | 'street' | 'building' | 'level' | 'unit' | 'postal', string>) {
	const unit = p.level || p.unit ? `#${joined([p.level, p.unit], '-')}` : '';
	const postal = p.postal ? `Singapore ${p.postal}` : '';
	return joined([joined([p.block, p.street], ' '), unit, p.building, postal], ', ');
}

function answerText(fieldType: string, answer: unknown, subFields: Labels = {}): string {
	if (!isObj(answer)) return Array.isArray(answer) ? answer.map(str).join(', ') : str(answer);
	switch (fieldType) {
		case 'signature':
			return 'Signed';
		case 'radiobutton':
			return answer.isOthersInput ? `Others: ${inner(answer)}` : inner(answer);
		case 'checkbox':
			return Array.isArray(answer.value)
				? answer.value
						.map((v) => (v === OTHERS ? `Others: ${str(answer.othersInput)}` : str(v)))
						.join(', ')
				: inner(answer);
		case 'address':
			return address({
				block: inner(answer.blockNumber),
				street: inner(answer.streetName),
				building: inner(answer.buildingName),
				level: inner(answer.levelNumber),
				unit: inner(answer.unitNumber),
				postal: inner(answer.postalCode)
			});
		case 'table':
			return Object.values(answer)
				.filter(isObj)
				.sort((a, b) => Number(a.rowNum) - Number(b.rowNum))
				.map((row) => {
					const cells = isObj(row.value) ? row.value : {};
					// Column labels are in the form's order; the cells may not be.
					const ids = [...new Set([...Object.keys(subFields), ...Object.keys(cells)])];
					return ids.map((id) => `${subFields[id]?.question ?? id}: ${str(cells[id])}`).join('; ');
				})
				.join('\n');
		case 'children':
			return Object.values(answer)
				.filter(isObj)
				.map((child) =>
					Object.entries(isObj(child.value) ? child.value : {})
						.map(([name, v]) => `${name}: ${inner(v)}`)
						.join('; ')
				)
				.join('\n');
		case 'attachment':
			if (typeof answer.value === 'string') return answer.value;
			return Object.values(answer)
				.filter(isObj)
				.sort((a, b) => Number(a.order) - Number(b.order))
				.map((f) => (isObj(f.value) ? str(f.value.filename) : ''))
				.join(', ');
		default:
			return Array.isArray(answer.value) ? answer.value.map(str).join(', ') : inner(answer);
	}
}

/** Current format. `formFields` lists every question in form order, including blank ones. */
export function columnsFromV4(
	responses: Record<string, Meta & { answer?: unknown }>,
	formFields: Record<string, Meta> = {}
): Column[] {
	const ids = [...new Set([...Object.keys(formFields), ...Object.keys(responses)])];
	return ids.flatMap((id) => {
		const meta = formFields[id];
		const response = responses[id];
		const fieldType = response?.fieldType ?? meta?.fieldType ?? '';
		if (NOT_QUESTIONS.has(fieldType)) return [];
		return {
			key: id,
			label: meta?.question || response?.question || id,
			value: response
				? answerText(fieldType, response.answer, meta?.subFields ?? response.subFields)
				: ''
		};
	});
}

type LegacyField = {
	_id: string;
	question: string;
	fieldType: string;
	isHeader?: boolean;
	answer?: string;
	answerArray?: string[] | string[][];
};

/** Legacy format: an ordered list that already includes blank questions. */
export function columnsFromLegacy(fields: LegacyField[]): Column[] {
	return fields
		.filter((f) => !f.isHeader && !NOT_QUESTIONS.has(f.fieldType))
		.map((f) => ({ key: f._id, label: f.question || f._id, value: legacyText(f) }));
}

function legacyText({ fieldType, answer, answerArray }: LegacyField): string {
	if (!answerArray) return answer ?? '';
	if (answerArray.length === 0) return '';
	if (fieldType === 'signature') return 'Signed';
	if (fieldType === 'address') {
		const [block, street, building, level, unit, postal] = answerArray.map((v) => str(v));
		return address({
			block: block ?? '',
			street: street ?? '',
			building: building ?? '',
			level: level ?? '',
			unit: unit ?? '',
			postal: postal ?? ''
		});
	}
	return Array.isArray(answerArray[0])
		? (answerArray as string[][]).map((row) => row.join('; ')).join('\n')
		: answerArray.join(', ');
}
