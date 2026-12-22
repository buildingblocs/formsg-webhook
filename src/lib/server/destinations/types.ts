import type { Column } from '../answers.ts';

export type Target = { id: string; optionId: string };
/** Runs work while no other submission can change this form's columns. */
export type LockColumns = <T>(fn: () => Promise<T>) => Promise<T>;

export type WriteJob = {
	formId: string;
	target: Target;
	responseId: string;
	columns: Column[];
	/** What an earlier write returned, if there was one. */
	ref: string | null;
	/** An earlier attempt may have saved this submission, so look before adding. */
	mayExist: boolean;
	lockColumns: LockColumns;
};

export interface Destination {
	/** Lists the tabs or databases behind a pasted link. */
	inspect(link: string): Promise<{ id: string; title: string; options: { id: string; name: string }[] }>;
	/** Creates the basic columns, which also proves the app can write there. */
	prepare(job: Pick<WriteJob, 'formId' | 'target' | 'lockColumns'>): Promise<void>;
	write(job: WriteJob): Promise<string | null>;
}

/** Cuts text that the destination would refuse, and says so in the text itself. */
export function cut(text: string, max: number): string {
	const mark = '… [cut: too long]';
	return text.length <= max ? text : text.slice(0, max - mark.length) + mark;
}
