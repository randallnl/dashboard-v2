import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import { requirements } from '$lib/project-readiness';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ locals, platform, request }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireProjectManager(context);
	const input = (await request.json().catch(() => null)) as {
		id?: unknown;
		key?: unknown;
		skip?: unknown;
	} | null;
	if (
		typeof input?.id !== 'string' ||
		!input.id ||
		typeof input.key !== 'string' ||
		!Object.hasOwn(requirements, input.key) ||
		typeof input.skip !== 'boolean'
	)
		error(400, 'Choose a project and checklist item.');
	const project = await env.DB.prepare(
		"SELECT 1 FROM project_event_records WHERE source='project' AND id=?"
	)
		.bind(input.id)
		.first();
	if (!project) error(404, 'Project not found.');
	if (input.skip)
		await env.DB.prepare(
			'INSERT OR IGNORE INTO project_readiness_exclusions(project_id,requirement,member_id) VALUES(?,?,?)'
		)
			.bind(input.id, input.key, context.viewer.id)
			.run();
	else
		await env.DB.prepare(
			'DELETE FROM project_readiness_exclusions WHERE project_id=? AND requirement=?'
		)
			.bind(input.id, input.key)
			.run();
	return json({ ok: true });
};
