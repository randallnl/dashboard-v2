import { notifyCommunityMembers } from '$lib/server/votes/community-notices';
import { EventDirectory } from '$lib/server/monday/events';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { ProjectEventRepository } from '$lib/server/db';
import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { notifyNewVotes, notifySpecificVote } from '$lib/server/discord/vote-notifier';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const env = platform?.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireWritableMemberView(context);
	requireAdmin(context);
	const body = (await request.json().catch(() => null)) as {
		voteId?: unknown;
		retryEmails?: boolean;
	} | null;
	const voteId = typeof body?.voteId === 'string' ? body.voteId.trim() : '';
	if (body?.voteId !== undefined && !voteId) error(400, 'A motion is required.');
	if (body?.retryEmails) {
		const eventId = /^community:(\d+)$/u.exec(voteId)?.[1];
		if (!eventId) error(400, 'Select a community proposal.');
		const proposals = await new ProjectEventRepository(env!.DB).communityProposals();
		const event = proposals.find((item) => item.id === eventId && item.consentStartedAt === '');
		if (!event) error(409, 'This proposal is no longer waiting for notices.');
		const directory = new EventDirectory(
			new MondayClient(await mondayToken(env!.MONDAY_API_TOKEN))
		);
		if (!(await directory.isPendingProposal(eventId, event.source))) {
			error(409, 'This proposal is no longer pending on its Monday board.');
		}
		const result = await notifyCommunityMembers(env!, { eventId });
		if (!result.proposals) error(409, 'This proposal is no longer waiting for notices.');
		return json({
			failed: result.pending,
			message: `Sent ${result.sent} new emails. ${result.pending} pending. ${result.started ? 'The 48-hour review has started.' : 'Review starts once all notices are sent.'}`
		});
	}
	if (voteId) {
		const vote = await notifySpecificVote(env!, voteId);
		return json(
			{
				posted: 1,
				failed: 0,
				message: `“${vote.question}” was sent to Discord, even if it was previously announced.`
			},
			{ headers: { 'cache-control': 'private, no-store' } }
		);
	}

	const result = await notifyNewVotes(env!, Date.now());
	const message = result.failed
		? `Sent ${result.posted} notification${result.posted === 1 ? '' : 's'}; ${result.failed} failed.`
		: result.posted
			? `Sent ${result.posted} new vote notification${result.posted === 1 ? '' : 's'} to Discord.`
			: 'No new vote notifications needed to be sent.';

	return json({ ...result, message }, { headers: { 'cache-control': 'private, no-store' } });
};
