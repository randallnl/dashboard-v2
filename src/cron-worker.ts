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

function completed<T>(result: PromiseSettledResult<T>): T {
	if (result.status === 'rejected') throw result.reason;
	return result.value;
}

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
		const results = await Promise.allSettled([
			syncShiftsFromMonday(env),
			syncEventsFromMonday(env),
			syncMembersFromMonday(env),
			syncGivebutterFromMonday(env),
			syncEquipmentRequestsFromMonday(env),
			sendShiftSwitchReminders(env)
		] as const);
		const eventSync = results[1].status === 'fulfilled' ? results[1].value : null;
		const memberSync = results[2].status === 'fulfilled' ? results[2].value : null;

		let consentResolutions = { reviewed: 0, approved: 0, objected: 0, failed: 0 };
		try {
			if (eventSync && !eventSync.failed) {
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
			if (eventSync) discordVotes = await notifyNewVotes(env, scheduledTime);
		} catch (cause) {
			console.error(
				JSON.stringify({
					event: 'discord_vote_notification_failed',
					message: cause instanceof Error ? cause.message : 'Unknown notification error'
				})
			);
		}

		if (eventSync && memberSync && !memberSync.failed && memberSync.count > 0) {
			try {
				// During a partial project sync, only use proposals refreshed in this run.
				await notifyCommunityMembers(env, eventSync.failed ? { syncedAt: eventSync.syncedAt } : {});
			} catch (cause) {
				console.error(
					JSON.stringify({
						event: 'community_consent_notifications_failed',
						message: cause instanceof Error ? cause.message : 'Unknown notification error'
					})
				);
			}
		} else {
			console.warn(
				JSON.stringify({
					event: 'community_notices_waiting_for_sync',
					eventsAvailable: !!eventSync,
					memberCount: memberSync?.count,
					memberFailed: memberSync?.failed
				})
			);
		}
		let quickBooksSnapshot = { skipped: true, reason: 'Not attempted.' };
		try {
			quickBooksSnapshot = await syncQuickBooksFinanceSnapshotIfDue(env);
		} catch (cause) {
			const message = cause instanceof Error ? cause.message : 'Unknown error';
			console.error(JSON.stringify({ event: 'quickbooks_finance_sync_failed', message }));
			quickBooksSnapshot = { skipped: true, reason: `Failed: ${message}` };
		}

		// Keep unrelated failures visible to monitoring after independent work finishes.
		const shifts = completed(results[0]);
		const events = completed(results[1]);
		const members = completed(results[2]);
		const givebutter = completed(results[3]);
		const equipment = completed(results[4]);
		const switchReminders = completed(results[5]);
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
