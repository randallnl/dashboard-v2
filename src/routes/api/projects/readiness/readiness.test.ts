import { expect, it, vi } from 'vitest';
import { loadMemberContext, type MemberContext } from '$lib/server/auth/member-context';
import { PATCH } from './+server';
vi.mock('$lib/server/auth/member-context', async (original) => ({
	...(await original<typeof import('$lib/server/auth/member-context')>()),
	loadMemberContext: vi.fn()
}));

function setup(manager = true, as = false, key = 'registration', skip = true) {
	vi.mocked(loadMemberContext).mockResolvedValueOnce({
		viewerCapabilities: { canManageProjects: manager },
		viewer: { id: 'm1' },
		isViewingAs: as
	} as MemberContext);
	const run = vi.fn();
	const bind = vi.fn(() => ({ first: async () => ({ id: '42' }), run }));
	const prepare = vi.fn(() => ({ bind }));
	const event = {
		locals: {},
		platform: { env: { DB: { prepare } } },
		request: new Request('https://example.org', {
			method: 'PATCH',
			body: JSON.stringify({ id: '42', key, skip })
		})
	} as unknown as Parameters<typeof PATCH>[0];
	return { event, run, bind, prepare };
}
it.each([
	[false, false],
	[true, true]
])('rejects changes without writable project management access', async (manager, as) => {
	const { event, prepare } = setup(manager, as);
	await expect(PATCH(event)).rejects.toMatchObject({ status: 403 });
	expect(prepare).not.toHaveBeenCalled();
});
it('rejects invalid requirements', async () => {
	await expect(PATCH(setup(true, false, 'other').event)).rejects.toMatchObject({ status: 400 });
});
it('saves and removes exclusions for the chosen project only', async () => {
	const add = setup();
	await PATCH(add.event);
	expect(add.bind).toHaveBeenLastCalledWith('42', 'registration', 'm1');
	const undo = setup(true, false, 'registration', false);
	await PATCH(undo.event);
	expect(undo.bind).toHaveBeenLastCalledWith('42', 'registration');
	expect(undo.prepare).toHaveBeenLastCalledWith(
		expect.stringContaining('DELETE FROM project_readiness_exclusions')
	);
});
