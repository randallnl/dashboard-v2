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
