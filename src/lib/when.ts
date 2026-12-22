const format = new Intl.DateTimeFormat('en-SG', {
	timeZone: 'Asia/Singapore',
	dateStyle: 'medium',
	timeStyle: 'short'
});

/** Always Singapore time, so the server and browser agree. */
export const when = (time: number) => format.format(time);
