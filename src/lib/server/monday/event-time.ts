import { eventTimeInput } from '$lib/event-time';
import { newYorkDate } from '$lib/public/colab-updates';

const localClock = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'America/New_York',
	hourCycle: 'h23',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit'
});

// Monday stores a UTC date/time pair, but a date without a time is a calendar day.
export function eventDate(value: string | null | undefined, fallback: string) {
	if (value) {
		try {
			const { date, time } = JSON.parse(value);
			if (
				typeof date === 'string' &&
				typeof time === 'string' &&
				/^\d\d:\d\d(:\d\d)?$/.test(time)
			) {
				const instant = new Date(date + 'T' + time + 'Z');
				if (Number.isFinite(instant.getTime())) {
					return { day: newYorkDate(instant), at: instant.toISOString() };
				}
			}
		} catch {
			// Keep the rendered date for missing or malformed column values.
		}
	}
	return { day: fallback, at: '' };
}

// Preserve the local clock time when moving an event across a daylight-saving boundary.
export function moveEventTime(day: string, previous: unknown, requested?: unknown) {
	// Omitted times preserve existing data for status-only saves. Empty inputs clear it.
	if (requested === '') return '';
	if (
		requested !== undefined &&
		(typeof requested !== 'string' || !day || !/^([01]\d|2[0-3]):[0-5]\d$/.test(requested))
	)
		return null;
	if (!day) return '';
	const original = typeof previous === 'string' ? new Date(previous) : null;
	let clock = requested ? requested + ':00' : '';
	if (
		original &&
		Number.isFinite(original.getTime()) &&
		(requested === undefined || requested === eventTimeInput(previous))
	) {
		if (newYorkDate(original) === day) return original.toISOString();
		clock = localClock.format(original);
	}
	if (!clock) return '';
	const wallTime = Date.parse(day + 'T' + clock + 'Z');
	for (const offset of [4, 5]) {
		const candidate = new Date(wallTime + offset * 3600000);
		if (
			Number.isFinite(candidate.getTime()) &&
			newYorkDate(candidate) === day &&
			localClock.format(candidate) === clock
		)
			return candidate.toISOString();
	}
	return null;
}

export function mondayDate(day: string, at?: string) {
	if (!day) return {};
	return at ? { date: at.slice(0, 10), time: at.slice(11, 19) } : { date: day };
}
