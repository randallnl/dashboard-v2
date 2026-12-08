import { expect, it } from 'vitest';
import type { ProjectEventRecord, ProjectTask } from '$lib/types/domain';
import { taskActivity } from './task-activity';

const event = (tasks: Partial<ProjectTask>[]) =>
	({
		source: 'project',
		id: 'p',
		title: 'Project',
		dateValue: '',
		endDateValue: '',
		status: '',
		location: '',
		owner: '',
		adminOnly: false,
		syncedAt: '2026-12-08',
		record: { tasks }
	}) as ProjectEventRecord;
const task = { id: 't', title: 'Book room', status: 'Working', owner: 'Jamie' };
it('describes completion and individual comments once across repeated syncs', () => {
	const before = event([task]);
	const after = event([
		{
			...task,
			status: 'Done',
			completed: true,
			comments: [{ id: '42', author: 'Sam', body: 'Room confirmed', createdAt: '2026-12-08' }]
		}
	]);
	expect(taskActivity(before, after, 'Alex')).toMatchObject([
		{ body: 'Completed task “Book room” · Status: Working → Done', author: 'Alex' },
		{ id: 'task-comment:p:42', body: 'Comment on “Book room”\nRoom confirmed', author: 'Sam' }
	]);
	expect(taskActivity(after, after, 'Monday sync')).toEqual([]);
});
it('records owner and date changes without treating task order as a change', () => {
	const other = { id: 'u', title: 'Send invite' };
	const after = event([other, { ...task, owner: 'Kim', dueDate: '2026-12-12' }]);
	expect(taskActivity(event([task, other]), after, 'Monday sync').map((note) => note.body)).toEqual(
		['Updated task “Book room” · Owner: Jamie → Kim · Due date: unset → 2026-12-12']
	);
});
