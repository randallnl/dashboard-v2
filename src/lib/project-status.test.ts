import { expect, it } from 'vitest';
import { isCompletedProject } from './project-status';

it.each([
	'Did Not Attend',
	' did not attend ',
	'NO!',
	' no! ',
	'Complete',
	'Completed',
	'Completed Project',
	'Completed Event',
	'Done'
])('treats %s as a completed project', (status) => {
	expect(isCompletedProject(status)).toBe(true);
});

it.each(['Ongoing', 'Working on it', 'Incomplete', 'No', ''])(
	'does not mark %s complete',
	(status) => {
		expect(isCompletedProject(status)).toBe(false);
	}
);
