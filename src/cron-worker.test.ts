import { expect, it, vi, beforeEach } from 'vitest';
import { runScheduledShiftSync } from './cron-worker';

const mocks = vi.hoisted(() => ({
	events: vi.fn(),
	members: vi.fn(),
	notify: vi.fn(),
	approve: vi.fn()
}));
vi.mock('$lib/server/events/sync', () => ({ syncEventsFromMonday: mocks.events }));
vi.mock('$lib/server/members/sync', () => ({ syncMembersFromMonday: mocks.members }));
vi.mock('$lib/server/votes/community-notices', () => ({ notifyCommunityMembers: mocks.notify }));
vi.mock('$lib/server/votes/consent-resolution', () => ({
	resolveExpiredCommunityConsentVotes: mocks.approve
}));
vi.mock('$lib/server/shifts/sync', () => ({ syncShiftsFromMonday: async () => ({}) }));
vi.mock('$lib/server/equipment/sync', () => ({
	syncEquipmentRequestsFromMonday: async () => ({})
}));
vi.mock('$lib/server/givebutter/sync', () => ({
	syncGivebutterFromMonday: async () => {
		throw new Error('Givebutter sync failed');
	}
}));
vi.mock('$lib/server/discord/vote-notifier', () => ({ notifyNewVotes: vi.fn() }));
vi.mock('$lib/server/quickbooks/finance-sync', () => ({
	syncQuickBooksFinanceSnapshotIfDue: vi.fn()
}));
vi.mock('$lib/server/db', () => ({
	MemberRepository: class {},
	ShiftSwitchRepository: class {
		async listDueReminders() {
			return [];
		}
	}
}));
const env = {} as CronEnv;
beforeEach(() => {
	vi.clearAllMocks();
	mocks.events.mockResolvedValue({ failed: 0 });
	mocks.members.mockResolvedValue({ failed: 0, count: 21 });
});
it('sends notices even when Givebutter fails and still surfaces that sync error', async () => {
	await expect(runScheduledShiftSync(env, Date.now(), '*/15 * * * *')).rejects.toThrow(
		'Givebutter sync failed'
	);
	expect(mocks.notify).toHaveBeenCalledWith(env, {});
});
it('limits notices to refreshed records when a different project fails', async () => {
	mocks.events.mockResolvedValue({ failed: 1, syncedAt: '2026-12-26T20:00:00Z' });
	await expect(runScheduledShiftSync(env, Date.now(), 'cron')).rejects.toThrow();
	expect(mocks.notify).toHaveBeenCalledWith(env, { syncedAt: '2026-12-26T20:00:00Z' });
	expect(mocks.approve).not.toHaveBeenCalled();
});
it.each(['events', 'members'] as const)('defers emails if %s data is unavailable', async (key) => {
	mocks[key].mockRejectedValue(new Error('missing data'));
	await expect(runScheduledShiftSync(env, Date.now(), 'cron')).rejects.toThrow('missing data');
	expect(mocks.notify).not.toHaveBeenCalled();
});
