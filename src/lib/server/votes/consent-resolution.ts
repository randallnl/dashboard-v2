import { ProjectEventRepository, VoteRepository } from '$lib/server/db';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { EventDirectory } from '$lib/server/monday/events';
import {
	OBJECTION_RESPONSE,
	type VoteLogEntry,
	voteLogsForMotion,
	VoteDirectory
} from '$lib/server/monday/votes';
import { communityConsentVote } from '$lib/server/votes/eligibility';
import type { ProjectEventRecord } from '$lib/types/domain';

export type ConsentResolution = 'approve' | 'objected' | 'active' | 'ineligible';

export function communityConsentResolution(
	record: ProjectEventRecord,
	logs: VoteLogEntry[],
	now: Date
): ConsentResolution {
	const vote = communityConsentVote(record);
	if (!vote) return 'ineligible';
	if (!vote.deadline || new Date(vote.submittedAt) > now || new Date(vote.deadline) > now)
		return 'active';
	return voteLogsForMotion(logs, vote).some((entry) => entry.response === OBJECTION_RESPONSE)
		? 'objected'
		: 'approve';
}

export async function resolveExpiredCommunityConsentVotes(
	env: Pick<CronEnv, 'DB' | 'MONDAY_API_TOKEN'>,
	now: Date = new Date()
) {
	const repository = new ProjectEventRepository(env.DB);
	const records = await repository.communityProposals();
	const archived = await new VoteRepository(env.DB).archivedKeys();
	const pending = records.filter(
		(record) =>
			record.status.trim().toLocaleLowerCase('en-US') === 'pending' &&
			record.consentStartedAt !== '' &&
			!archived.has('community:' + record.id)
	);
	if (!pending.length) return { reviewed: 0, approved: 0, objected: 0, failed: 0 };

	const client = new MondayClient(await mondayToken(env.MONDAY_API_TOKEN));
	const logs = await new VoteDirectory(client).listVoteLog();
	const events = new EventDirectory(client);
	let reviewed = 0;
	let approved = 0;
	let objected = 0;
	let failed = 0;

	for (const record of pending) {
		const resolution = communityConsentResolution(record, logs, now);
		if (resolution === 'active' || resolution === 'ineligible') continue;
		reviewed += 1;
		if (resolution === 'objected') {
			objected += 1;
			continue;
		}
		try {
			if (!(await events.isPendingProposal(record.id, record.source))) continue;
			// An objection may have arrived while the Monday log was being read.
			const blocked = await env.DB.prepare(
				"SELECT 1 FROM vote_motion_archive WHERE vote_key=?1 UNION ALL SELECT 1 FROM vote_submissions WHERE vote_key=?1 AND (response=?2 OR response='') LIMIT 1"
			)
				.bind('community:' + record.id, OBJECTION_RESPONSE)
				.first();
			if (blocked) {
				objected++;
				continue;
			}
			await events.approveCommunityEvent(record.id, record.source);
			await repository.upsert({ ...record, status: 'Approved', syncedAt: now.toISOString() });
			approved += 1;
		} catch (cause) {
			failed += 1;
			console.error(
				JSON.stringify({
					event: 'community_consent_auto_approval_failed',
					itemId: record.id,
					message: cause instanceof Error ? cause.message : 'Unknown approval error'
				})
			);
		}
	}

	return { reviewed, approved, objected, failed };
}
