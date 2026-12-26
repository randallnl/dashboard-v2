import { afterEach, expect, it, vi } from 'vitest';
import { loadMemberContext, type MemberContext } from '$lib/server/auth/member-context';
import { VoteDirectory } from '$lib/server/monday/votes';
import { EquipmentRequestRepository, ProjectEventRepository, VoteRepository } from '$lib/server/db';
import { resolveExpiredCommunityConsentVotes } from '$lib/server/votes/consent-resolution';
import { POST } from './+server';
import { GET } from '../../../votes/+server';
import { POST as submit } from '../../../votes/submit/+server';

vi.mock('$lib/server/auth/member-context', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/auth/member-context')>()),
	loadMemberContext: vi.fn()
}));
afterEach(() => vi.restoreAllMocks());

function event(admin = true, preview = false) {
	const capabilities = { isAdmin: admin, canVote: true };
	vi.mocked(loadMemberContext).mockResolvedValue({
		viewer: { id: 'admin1' },
		capabilities,
		viewerCapabilities: capabilities,
		isViewingAs: preview
	} as MemberContext);
	return {
		locals: {},
		platform: { env: { DB: {}, MONDAY_API_TOKEN: 'mock' } },
		url: new URL('https://example.org/api/votes?archived=1'),
		request: new Request('https://example.org', {
			method: 'POST',
			body: JSON.stringify({ voteId: 'community:42', response: 'Approve' })
		})
	} as unknown as Parameters<typeof POST>[0];
}

it.each([
	[false, false],
	[true, true]
])('restricts archive actions and history to admins outside preview', async (admin, preview) => {
	await expect(POST(event(admin, preview))).rejects.toMatchObject({ status: 403 });
	await expect(
		GET(event(admin, preview) as unknown as Parameters<typeof GET>[0])
	).rejects.toMatchObject({ status: 403 });
});

function setup(archived: boolean) {
	vi.spyOn(VoteDirectory.prototype, 'listMotions').mockResolvedValue([]);
	vi.spyOn(VoteDirectory.prototype, 'listVoteLog').mockResolvedValue([]);
	vi.spyOn(EquipmentRequestRepository.prototype, 'list').mockResolvedValue([]);
	vi.spyOn(ProjectEventRepository.prototype, 'communityProposals').mockResolvedValue([
		{
			id: '42',
			source: 'community',
			title: 'Open studio',
			owner: 'Alex',
			status: 'Pending',
			consentStartedAt: '',
			syncedAt: '2026-01-01',
			dateValue: '',
			endDateValue: '',
			location: '',
			adminOnly: false,
			record: {}
		}
	]);
	vi.spyOn(VoteRepository.prototype, 'archivedKeys').mockResolvedValue(
		new Set(archived ? ['community:42'] : [])
	);
	return vi.spyOn(VoteRepository.prototype, 'archive').mockResolvedValue(undefined);
}

it('archives the server motion with the signed-in admin ID', async () => {
	const archive = setup(false);
	await POST(event());
	expect(archive).toHaveBeenCalledWith(
		expect.objectContaining({ id: 'community:42', question: 'Open studio' }),
		'admin1'
	);
});
it('blocks voting on archived motions even from a stale page', async () => {
	setup(true);
	await expect(submit(event() as unknown as Parameters<typeof submit>[0])).rejects.toMatchObject({
		status: 404
	});
});
it('skips automatic approval of expired archived community motions', async () => {
	setup(true);
	const records = await new ProjectEventRepository({} as D1Database).communityProposals();
	records[0].consentStartedAt = '2026-01-01';
	const result = await resolveExpiredCommunityConsentVotes({} as CronEnv, new Date('2026-01-10'));
	expect(result.reviewed).toBe(0);
	expect(VoteDirectory.prototype.listVoteLog).not.toHaveBeenCalled();
});
