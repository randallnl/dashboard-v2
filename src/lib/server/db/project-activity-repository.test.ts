import { describe, expect, it, vi } from 'vitest';
import { ProjectActivityRepository } from './project-activity-repository';
import type { Database } from './types';

describe('ProjectActivityRepository.listRecent', () => {
	it('includes task comments alongside project activity', async () => {
		const all = vi.fn().mockResolvedValue({
			results: [
				{
					id: 'task-comment:project-1:task-comment-1',
					kind: 'task_comment',
					source: 'project',
					event_id: 'project-1',
					title: 'Community workshop',
					summary: 'Task: Confirm venue · The room is booked.',
					author_label: 'Alex',
					created_at: '2026-11-20T15:30:00.000Z'
				}
			]
		});
		const bind = vi.fn();
		const statement = { bind, all } as unknown as D1PreparedStatement;
		bind.mockReturnValue(statement);
		const prepare = vi.fn().mockReturnValue(statement);
		const repository = new ProjectActivityRepository({ prepare } as unknown as Database);

		await expect(repository.listRecent()).resolves.toEqual([
			expect.objectContaining({
				kind: 'task_comment',
				title: 'Community workshop',
				summary: 'Task: Confirm venue · The room is booked.',
				authorLabel: 'Alex'
			})
		]);
		expect(prepare).toHaveBeenCalledWith(expect.stringContaining("json_each(record.record_json, '$.tasks')"));
		expect(prepare).toHaveBeenCalledWith(expect.stringContaining("'task_comment' AS kind"));
		const sql = String(prepare.mock.calls[0][0]);
		const outerQuery = sql.slice(sql.indexOf('SELECT * FROM ('));
		// Each UNION ALL adds one term to D1's five-term compound SELECT limit.
		expect(outerQuery.match(/UNION ALL/g)?.length ?? 0).toBeLessThan(5);
		expect(bind).toHaveBeenCalledWith(16);
	});
});
