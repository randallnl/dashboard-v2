import { deliverMentions } from '$lib/server/comment-mentions';
import { notifyCommunityMembers } from '$lib/server/votes/community-notices';
import { syncEquipmentRequestsFromMonday } from '$lib/server/equipment/sync';
import { notifyNewVotes } from '$lib/server/discord/vote-notifier';
import { syncEventsFromMonday } from '$lib/server/events/sync';
import { syncGivebutterFromMonday } from '$lib/server/givebutter/sync';
import { syncMembersFromMonday } from '$lib/server/members/sync';
import { syncShiftsFromMonday } from '$lib/server/shifts/sync';
import { MemberRepository, ShiftSwitchRepository } from '$lib/server/db';
import { sendShiftSwitchEmail } from '$lib/server/shifts/switch-email';
import { resolveExpiredCommunityConsentVotes } from '$lib/server/votes/consent-resolution';
import { syncQuickBooksFinanceSnapshotIfDue } from '$lib/server/quickbooks/finance-sync';

type ScheduledSyncResults = [
	Awaited<ReturnType<typeof syncShiftsFromMonday>>,
	Awaited<ReturnType<typeof syncEventsFromMonday>>,
	Awaited<ReturnType<typeof syncMembersFromMonday>>,
	Awaited<ReturnType<typeof syncGivebutterFromMonday>>,
	Awaited<ReturnType<typeof syncEquipmentRequestsFromMonday>>,
	Awaited<ReturnType<typeof sendShiftSwitchReminders>>
];

async function sendShiftSwitchReminders(env: CronEnv): Promise<number> {
	const today = new Date().toISOString().slice(0, 10);
	const throughDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
	const repository = new ShiftSwitchRepository(env.DB);
	const members = new MemberRepository(env.DB);
	const requests = await repository.listDueReminders(today, throughDate);
	let sent = 0;
	for (const request of requests) {
		const [requester, replacement] = await Promise.all([
			members.findById(request.requesterMemberId),
			members.findById(request.replacementMemberId)
		]);
		for (const member of [requester, replacement]) {
			if (!member?.email) continue;
			try {
				await sendShiftSwitchEmail(
					env.EMAIL,
					env.LOGIN_FROM_EMAIL,
					env.LOGIN_FROM_NAME,
					member.email,
					request,
					'reminder'
				);
				sent += 1;
			} catch (cause) {
				console.error(
					JSON.stringify({
						event: 'shift_switch_reminder_failed',
						requestId: request.id,
						memberId: member.id,
						message: cause instanceof Error ? cause.message : 'Unknown email error'
					})
				);
			}
		}
		await repository.markReminded(request.id, new Date().toISOString());
	}
	return sent;
}

export async function runScheduledShiftSync(
	env: CronEnv,
	scheduledTime: number,
	cron: string
): Promise<void> {
	const startedAt = Date.now();
	try {
		let syncFailure: unknown;
		let syncResults: ScheduledSyncResults | undefined;
		try {
			syncResults = await Promise.all([
				syncShiftsFromMonday(env),
				syncEventsFromMonday(env),
				syncMembersFromMonday(env),
				syncGivebutterFromMonday(env),
				syncEquipmentRequestsFromMonday(env),
				sendShiftSwitchReminders(env)
			]);
		} catch (cause) {
			syncFailure = cause;
		}

		if (!syncResults) throw syncFailure;

		let consentResolutions = { reviewed: 0, approved: 0, objected: 0, failed: 0 };
		try {
			if (!syncResults[1].failed) {
				consentResolutions = await resolveExpiredCommunityConsentVotes(
					env,
					new Date(scheduledTime)
				);
			}
		} catch (cause) {
			console.error(
				JSON.stringify({
					event: 'community_consent_resolution_failed',
					message: cause instanceof Error ? cause.message : 'Unknown resolution error'
				})
			);
		}

		let discordVotes = { eligible: 0, posted: 0, failed: 0 };
		try {
			discordVotes = await notifyNewVotes(env, scheduledTime);
		} catch (cause) {
			console.error(
				JSON.stringify({
					event: 'discord_vote_notification_failed',
					message: cause instanceof Error ? cause.message : 'Unknown notification error'
				})
			);
		}

		if (!syncResults[1].failed && !syncResults[2].failed && syncResults[2].count > 0) {
			try {
				await notifyCommunityMembers(env);
			} catch {
				console.error(JSON.stringify({ event: 'community_consent_notifications_failed' }));
			}
		}
		let quickBooksSnapshot = { skipped: true, reason: 'Not attempted.' };
		try {
			quickBooksSnapshot = await syncQuickBooksFinanceSnapshotIfDue(env);
		} catch (cause) {
			const message = cause instanceof Error ? cause.message : 'Unknown error';
			console.error(JSON.stringify({ event: 'quickbooks_finance_sync_failed', message }));
			quickBooksSnapshot = { skipped: true, reason: `Failed: ${message}` };
		}

		const [shifts, events, members, givebutter, equipment, switchReminders] = syncResults;
		console.log(
			JSON.stringify({
				event: 'scheduled_shift_sync_completed',
				cron,
				scheduledTime,
				shiftCount: shifts.count,
				shiftFailed: shifts.failed,
				eventCount: events.count,
				eventFailed: events.failed,
				memberCount: members.count,
				memberFailed: members.failed,
				memberRemoved: members.removed,
				memberOnboardingQueued: members.onboarding.queued,
				memberOnboardingCompleted: members.onboarding.completed,
				memberOnboardingFailed: members.onboarding.failed,
				givebutterCount: givebutter.count,
				givebutterFailed: givebutter.failed,
				givebutterRemoved: givebutter.removed,
				equipmentCount: equipment.count,
				equipmentFailed: equipment.failed,
				equipmentRemoved: equipment.removed,
				consentVotesReviewed: consentResolutions.reviewed,
				consentVotesApproved: consentResolutions.approved,
				consentVotesObjected: consentResolutions.objected,
				consentVotesFailed: consentResolutions.failed,
				discordVotesEligible: discordVotes.eligible,
				discordVotesPosted: discordVotes.posted,
				discordVotesFailed: discordVotes.failed,
				quickBooksSnapshotSkipped: quickBooksSnapshot.skipped,
				quickBooksSnapshotReason: quickBooksSnapshot.reason,
				switchReminders,
				syncedAt: shifts.syncedAt > events.syncedAt ? shifts.syncedAt : events.syncedAt,
				durationMs: Date.now() - startedAt
			})
		);
	} catch (cause) {
		console.error(
			JSON.stringify({
				event: 'scheduled_shift_sync_failed',
				cron,
				scheduledTime,
				durationMs: Date.now() - startedAt,
				message: cause instanceof Error ? cause.message : 'Unknown error'
			})
		);
		throw cause;
	}
}

export default {
	async scheduled(controller, env, ctx): Promise<void> {
		ctx.waitUntil(deliverMentions(env));
		ctx.waitUntil(runScheduledShiftSync(env, controller.scheduledTime, controller.cron));
	}
} satisfies ExportedHandler<CronEnv>;
