import { expect, it, vi } from 'vitest';
import { loadMemberContext, type MemberContext } from './auth/member-context';
import { taskSignup, projectVolunteerTasks } from './volunteer-tasks';

vi.mock('./auth/member-context', async (importOriginal) => ({
	...(await importOriginal<typeof import('./auth/member-context')>()),
	loadMemberContext: vi.fn()
}));

function submit(intent: string, viewingAs = false, changes = 1) {
	vi.mocked(loadMemberContext).mockResolvedValueOnce({
		viewer: { id: 'viewer' },
		isViewingAs: viewingAs
	} as MemberContext);
	const bind = vi.fn(() => ({ run: async () => ({ meta: { changes } }) }));
	const prepare = vi.fn(() => ({ bind }));
	const request = new Request('https://example.org/volunteer?/taskSignup', {
		method: 'POST',
		body: new URLSearchParams({ projectId: 'p', taskId: 't', memberId: 'someone-else', intent })
	});
	const result = taskSignup({
		request,
		locals: {},
		platform: { env: { DB: { prepare } } }
	} as unknown as Parameters<typeof taskSignup>[0]);
	return { result, prepare, bind };
}

it.each(['join', 'withdraw'])('uses the authenticated member for %s', async (intent) => {
	const { result, bind } = submit(intent);
	await expect(result).resolves.toMatchObject({ projectId: 'p', taskId: 't' });
	expect(bind).toHaveBeenCalledWith('p', 't', 'viewer');
});
it('blocks acting for another member', async () => {
	const { result, prepare } = submit('join', true);
	await expect(result).rejects.toMatchObject({ status: 403 });
	expect(prepare).not.toHaveBeenCalled();
});
it('reports stale signups when a listing closes', async () => {
	await expect(submit('join', false, 0).result).resolves.toMatchObject({ status: 409 });
});
it('keeps each roster with its own task and skips empty join rows', async () => {
	const results = [
		{ task_id: 'a', has_signup: 1, name: 'Sam' },
		{ task_id: 'a', has_signup: 1, name: 'Jo' },
		{ task_id: 'b', has_signup: 0, name: 'Member' }
	];
	const db = {
		prepare: () => ({ bind: () => ({ all: async () => ({ results }) }) })
	} as unknown as D1Database;
	expect(await projectVolunteerTasks(db, 'p')).toEqual([
		{ task_id: 'a', volunteers: ['Sam', 'Jo'] },
		{ task_id: 'b', volunteers: [] }
	]);
});
