export const completedProjectStatuses: readonly string[] = [
	'complete',
	'completed',
	'completed project',
	'completed event',
	'done',
	'did not attend',
	'no!'
];

export function isCompletedProject(status: string): boolean {
	return completedProjectStatuses.includes(status.trim().toLowerCase());
}
