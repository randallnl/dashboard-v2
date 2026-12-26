import { isCoLabMember } from '$lib/auth/capabilities';
import {
	loadMemberContext,
	requireVoter,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { MemberRepository, VoteRepository } from '$lib/server/db';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { voteLogForMember, voteLogsForMotion, VoteDirectory } from '$lib/server/monday/votes';
import { openMotions } from '$lib/server/votes/open-motions';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, url }) => {
	const env = platform?.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireVoter(context);
	const archived = url.searchParams.get('archived') === '1';
	if (archived) {
		requireAdmin(context);
		requireWritableMemberView(context);
	}
	const token = await mondayToken(env!.MONDAY_API_TOKEN);
	const directory = new VoteDirectory(new MondayClient(token));
	const [motions, logs] = await Promise.all([
		archived
			? new VoteRepository(env!.DB).archivedMotions()
			: openMotions(
					env!.DB,
					directory,
					context.capabilities.isAdmin || isCoLabMember(context.member)
				),
		directory.listVoteLog()
	]);
	const members = await new MemberRepository(env!.DB).search('', 100);
	const memberNames = new Map(members.map((member) => [member.id, member.preferredName]));
	const votes = motions.map((vote) => {
		const recorded = voteLogForMember(logs, context.member.id, vote);
		return {
			...vote,
			hasVoted: Boolean(recorded),
			recordedResponse: recorded?.response ?? '',
			recordedComment: recorded?.comment ?? '',
			submissions: voteLogsForMotion(logs, vote).map((entry) => ({
				id: entry.id,
				memberId: entry.memberId,
				memberName:
					memberNames.get(entry.memberId) || entry.voterLabel.split('|')[0]?.trim() || 'Member',
				response: entry.response,
				comment: entry.comment
			}))
		};
	});
	return json({ votes }, { headers: { 'cache-control': 'private, no-store' } });
};
