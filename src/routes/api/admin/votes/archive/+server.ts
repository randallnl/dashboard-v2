import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { VoteRepository } from '$lib/server/db';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { VoteDirectory } from '$lib/server/monday/votes';
import { openMotions } from '$lib/server/votes/open-motions';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const env = platform?.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireAdmin(context);
	requireWritableMemberView(context);
	const body = (await request.json().catch(() => null)) as { voteId?: unknown } | null;
	const id = typeof body?.voteId === 'string' ? body.voteId.trim() : '';
	if (!id) error(400, 'Choose a motion to archive.');
	const directory = new VoteDirectory(new MondayClient(await mondayToken(env!.MONDAY_API_TOKEN)));
	const vote = (await openMotions(env!.DB, directory, true)).find((v) => v.id === id);
	if (!vote) error(404, 'This motion is no longer open.');
	await new VoteRepository(env!.DB).archive(vote, context.viewer.id);
	return json({ ok: true });
};
