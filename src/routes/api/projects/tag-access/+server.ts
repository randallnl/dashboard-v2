import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ locals, platform, url }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireProjectManager(context);
	const projectId = url.searchParams.get('projectId');
	const memberId = url.searchParams.get('memberId');
	if (!projectId || !memberId) error(400, 'Choose a project and tagged member.');
	await env.DB.prepare('DELETE FROM project_tag_access WHERE project_id=? AND member_id=?')
		.bind(projectId, memberId)
		.run();
	return json({ ok: true });
};
