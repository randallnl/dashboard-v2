const clock = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/New_York',
	hour: 'numeric',
	minute: '2-digit',
	timeZoneName: 'short'
});

export function withEventTime(label: string, at: unknown): string {
	if (!label || typeof at !== 'string' || !at) return label;
	const instant = new Date(at);
	return Number.isFinite(instant.getTime()) ? label + ' · ' + clock.format(instant) : label;
}

const inputClock = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'America/New_York',
	hourCycle: 'h23',
	hour: '2-digit',
	minute: '2-digit'
});

export function eventTimeInput(at: unknown): string {
	if (typeof at !== 'string' || !at) return '';
	const instant = new Date(at);
	return Number.isFinite(instant.getTime()) ? inputClock.format(instant) : '';
}
