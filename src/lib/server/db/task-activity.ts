import type { ProjectEventRecord, ProjectTask } from '$lib/types/domain';

type Note = { id: string; body: string; author: string; date: string };

export function taskActivity(
	previous: ProjectEventRecord,
	next: ProjectEventRecord,
	actor: string
): Note[] {
	if (next.source !== 'project' || !Array.isArray(next.record.tasks)) return [];
	const before = new Map<string, ProjectTask>(
		((previous.record.tasks as ProjectTask[]) ?? []).map((task) => [task.id, task])
	);
	const notes: Note[] = [];
	for (const task of next.record.tasks as ProjectTask[]) {
		const prior = before.get(task.id);
		const changes: string[] = [];
		const name = '“' + task.title + '”';
		const label = !prior
			? 'Created task'
			: task.completed && !prior.completed
				? 'Completed task'
				: prior.completed && !task.completed
					? 'Reopened task'
					: 'Updated task';
		for (const [field, title] of [
			['title', 'Name'],
			['owner', 'Owner'],
			['status', 'Status'],
			['dueDate', 'Due date'],
			['completionDate', 'Completion date']
		] as const) {
			const old = prior?.[field] || '';
			const value = task[field] || '';
			if (old !== value && (prior || field !== 'title')) {
				changes.push(
					prior ? `${title}: ${old || 'unset'} → ${value || 'unset'}` : `${title}: ${value}`
				);
			}
		}
		const filenames = (item?: ProjectTask) =>
			new Set((item?.attachments ?? []).map((file) => file.name));
		const oldFiles = filenames(prior);
		const newFiles = filenames(task);
		for (const file of newFiles) if (!oldFiles.has(file)) changes.push('Attached ' + file);
		for (const file of oldFiles)
			if (!newFiles.has(file)) changes.push('Removed attachment ' + file);
		if (!prior || changes.length || Boolean(task.completed) !== Boolean(prior.completed)) {
			notes.push({
				id:
					'task-update:' + next.id + ':' + task.id + ':' + (prior ? previous.syncedAt : 'created'),
				body: [label + ' ' + name, ...changes].join(' · '),
				author: actor,
				date: next.syncedAt
			});
		}
		const seen = new Set((prior?.comments ?? []).map((comment) => comment.id));
		for (const comment of task.comments ?? []) {
			if (seen.has(comment.id) || !comment.id || !comment.body.trim()) continue;
			notes.push({
				id: 'task-comment:' + next.id + ':' + comment.id,
				body: 'Comment on ' + name + '\n' + comment.body,
				author: comment.author || actor,
				date: comment.createdAt || next.syncedAt
			});
		}
	}
	return notes;
}
