const completedStatuses = new Set([
	'complete',
	'completed',
	'completed project',
	'completed event',
	'done',
	'did not attend',
	'no!'
]);

export function isCompletedProject(status: string): boolean {
	return completedStatuses.has(status.trim().toLowerCase());
}
