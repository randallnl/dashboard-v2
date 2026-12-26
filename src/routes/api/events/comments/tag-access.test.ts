import { afterEach, expect, it, vi } from 'vitest';
import { loadMemberContext, type MemberContext } from '$lib/server/auth/member-context';
import { ProjectEventRepository } from '$lib/server/db';
import { POST } from './+server';
import { DELETE } from '../../projects/tag-access/+server';
vi.mock('$lib/server/auth/member-context', async (original) => ({
	...(await original<typeof import('$lib/server/auth/member-context')>()),
	loadMemberContext: vi.fn()
}));
vi.mock('$lib/server/comment-mentions', () => ({
	deliverMentions: vi.fn().mockResolvedValue(undefined)
}));
afterEach(() => vi.restoreAllMocks());

function setup(
	manager = true,
	source: 'project' | 'community' = 'project',
	body = 'Hello @Alex J.',
	as = false
) {
	const capabilities = { canManageProjects: manager };
	const member = { id: 'author', preferredName: 'Sam', membershipType: 'Volunteer' };
	vi.mocked(loadMemberContext).mockResolvedValue({
		viewer: member,
		member,
		capabilities,
		viewerCapabilities: capabilities,
		isViewingAs: as
	} as MemberContext);
	vi.spyOn(ProjectEventRepository.prototype, 'findById').mockResolvedValue({
		id: '42',
		source,
		adminOnly: false,
		openToVolunteers: true,
		location: '',
		record: {},
		title: 'Show',
		dateValue: '',
		endDateValue: '',
		status: '',
		owner: '',
		syncedAt: ''
	});
	const batch = vi.fn(),
		run = vi.fn();
	const bind = vi.fn(() => ({
		run,
		all: async () => ({
			results: [{ id: 'tagged', preferredName: 'Alex Jones', membershipType: 'Volunteer' }]
		})
	}));
	const prepare = vi.fn(() => ({ bind }));
	const event = {
		locals: {},
		platform: { ctx: { waitUntil: vi.fn() }, env: { DB: { batch, prepare } } },
		url: new URL('https://example.org/?projectId=42&memberId=tagged'),
		request: new Request('https://example.org/', {
			method: 'POST',
			body: JSON.stringify({ eventId: '42', source, body, mentionIds: ['tagged', 'tagged'] })
		})
	} as unknown as Parameters<typeof POST>[0];
	return { event, batch, run, bind, prepare };
}
it('writes a project manager comment and its exact member grants together', async () => {
	const { event, batch, bind } = setup();
	expect((await POST(event)).status).toBe(201);
	expect(batch).toHaveBeenCalledOnce();
	expect(bind).toHaveBeenLastCalledWith('42', 'author', '["tagged"]');
});
it.each([
	[false, 'project'],
	[true, 'community']
] as const)('keeps ordinary mentions separate from access grants', async (manager, source) => {
	const { event, batch, prepare } = setup(manager, source);
	await POST(event);
	expect(batch).toHaveBeenCalledOnce();
	expect(prepare).toHaveBeenCalledWith(expect.stringContaining('INTO comment_mentions'));
	expect(prepare).not.toHaveBeenCalledWith(expect.stringContaining('INTO project_tag_access'));
});
it('rejects a removed tag before saving a comment', async () => {
	const { event, batch } = setup(true, 'project', 'No tag');
	await expect(POST(event)).rejects.toMatchObject({ status: 400 });
	expect(batch).not.toHaveBeenCalled();
});
it.each([
	[false, false],
	[true, true]
])('restricts removing access to managers outside preview', async (manager, as) => {
	const { event, run } = setup(manager, 'project', '', as);
	await expect(DELETE(event as unknown as Parameters<typeof DELETE>[0])).rejects.toMatchObject({
		status: 403
	});
	expect(run).not.toHaveBeenCalled();
});
it('only removes the selected comment grant', async () => {
	const { event, bind, prepare } = setup();
	await DELETE(event as unknown as Parameters<typeof DELETE>[0]);
	expect(prepare).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM project_tag_access'));
	expect(bind).toHaveBeenCalledWith('42', 'tagged');
});
