import { assignedSubmissionGroups } from '$lib/server/project-access';
import { error, json, isHttpError } from '@sveltejs/kit';
import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { SubmissionDirectory } from '$lib/server/monday/submissions';
import type { ReviewEntry } from '$lib/submissions';
import type { RequestHandler, RequestEvent } from './$types';

const reply = (data: unknown) => json(data, { headers: { 'cache-control': 'private, no-store' } });
async function access({ locals, platform, url }: RequestEvent, write = false) {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	if (write) {
		requireWritableMemberView(context);
		requireAdmin(context);
	}
	const admin = context.viewerCapabilities.isAdmin && !context.isViewingAs;
	const group = url.searchParams.get('group') || '';
	const id = url.searchParams.get('item') || '';
	if (group.length > 200 || (id && (!group || !/^\d{1,30}$/.test(id))))
		error(400, 'Invalid submission selection.');
	const allowed = admin
		? null
		: context.isViewingAs && context.capabilities.isAdmin
			? (
					await env.DB.prepare(
						'SELECT group_id AS id,group_title AS title,project_id AS projectId FROM submission_project_links ORDER BY group_title COLLATE NOCASE'
					).all<{ id: string; title: string; projectId: string }>()
				).results
			: await assignedSubmissionGroups(env.DB, context.member);
	if (allowed && (!allowed.length || (group && !allowed.some((g) => g.id === group))))
		error(
			403,
			'CoLab membership and a confirmed volunteer assignment on the linked project are required.'
		);
	const directory = new SubmissionDirectory(
		new MondayClient(await mondayToken(env.MONDAY_API_TOKEN))
	);
	return { allowed, db: env.DB, reviewer: context.viewer, directory, group, id };
}
function handleFailure(cause: unknown): never {
	if (isHttpError(cause)) throw cause;
	error(
		502,
		'Could not confirm the operation. Refresh to check Monday and the review history before retrying.'
	);
}

export const GET: RequestHandler = async (event) => {
	const { allowed, db, directory, group, id } = await access(event);
	try {
		if (event.url.searchParams.get('attention') === '1') {
			if (allowed) error(403, 'Administrator access required.');
			const links = await db
				.prepare('SELECT group_id,project_id FROM submission_project_links')
				.all<{ group_id: string; project_id: string }>();
			const reviewed = await db
				.prepare('SELECT DISTINCT item_id FROM submission_reviews')
				.all<{ item_id: string }>();
			const seen = new Set(reviewed.results.map((r) => r.item_id));
			const counts = [];
			let partial = false;
			for (const link of links.results) {
				try {
					const items = await directory.list(link.group_id);
					const count = items.filter(
						(item) =>
							!seen.has(item.id) &&
							/^(pending|new|unassigned|submitted|not reviewed|awaiting review|to review)?$/i.test(
								item.status
							)
					).length;
					if (count) counts.push({ group: link.group_id, projectId: link.project_id, count });
				} catch {
					partial = true;
				}
			}
			return reply({ counts, partial });
		}
		if (!group) {
			if (allowed) return reply({ groups: allowed, decisions: [] });
			const [board, links] = await Promise.all([
				directory.groups(),
				db
					.prepare('SELECT group_id,project_id FROM submission_project_links')
					.all<{ group_id: string; project_id: string }>()
			]);
			const projects = new Map(links.results.map((row) => [row.group_id, row.project_id]));
			return reply({
				...board,
				groups: board.groups.map((g) => ({ ...g, projectId: projects.get(g.id) ?? '' }))
			});
		}
		if (!id) return reply({ items: await directory.list(group) });
		const submission = await directory.read(group, id);
		if (allowed) return reply({ submission: { ...submission, mondayUrl: '' }, history: [] });
		const history = await db
			.prepare(
				'SELECT reviewer_name,kind,body,created_at FROM submission_reviews WHERE item_id=? ORDER BY created_at DESC'
			)
			.bind(id)
			.all<ReviewEntry>();
		return reply({ submission, history: history.results });
	} catch (cause) {
		handleFailure(cause);
	}
};
export const POST: RequestHandler = async (event) => {
	const { db, reviewer, directory, group, id } = await access(event, true);
	if (!group || !event.request.headers.get('content-type')?.startsWith('application/json'))
		error(400, 'Select a submission.');
	const input = (await event.request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!input) error(400, 'Invalid review.');
	const kind = input.kind;
	if (kind === 'link' && !id) {
		const { projectId, expected } = input;
		if (typeof projectId !== 'string' || typeof expected !== 'string' || projectId === expected)
			error(400, 'Choose a different project.');
		try {
			let result;
			if (!projectId) {
				result = await db
					.prepare('DELETE FROM submission_project_links WHERE group_id=? AND project_id=?')
					.bind(group, expected)
					.run();
			} else {
				const current = (await directory.groups()).groups.find((g) => g.id === group);
				if (!current) error(404, 'This group is unavailable. Refresh the board.');
				const exists = await db
					.prepare("SELECT id FROM project_event_records WHERE source='project' AND id=?")
					.bind(projectId)
					.first();
				if (!exists) error(404, 'Workspace project unavailable. Reload the page.');
				result = expected
					? await db
							.prepare(
								'UPDATE submission_project_links SET project_id=?,group_title=? WHERE group_id=? AND project_id=?'
							)
							.bind(projectId, current.title, group, expected)
							.run()
					: await db
							.prepare(
								'INSERT INTO submission_project_links(group_id,group_title,project_id) VALUES(?,?,?) ON CONFLICT(group_id) DO NOTHING'
							)
							.bind(group, current.title, projectId)
							.run();
			}
			if (!result.meta.changes)
				error(409, 'The project link changed. Refresh the board before trying again.');
			return reply({ projectId });
		} catch (cause) {
			handleFailure(cause);
		}
	}
	if (!id) error(400, 'Select a submission.');
	const note = typeof input.body === 'string' ? input.body.trim() : '';
	if (kind === 'note') {
		if (!note || note.length > 6000) error(400, 'Enter a review note of up to 6,000 characters.');
	} else if (
		kind !== 'decision' ||
		typeof input.expected !== 'string' ||
		typeof input.label !== 'string' ||
		typeof input.labelId !== 'number'
	)
		error(400, 'Choose a Monday status.');
	try {
		const item = await directory.read(group, id);
		const status =
			kind === 'decision'
				? await directory.decide(
						item,
						input.expected as string,
						input.labelId as number,
						input.label as string
					)
				: item.status;
		const entry: ReviewEntry = {
			kind,
			reviewer_name: reviewer.preferredName || reviewer.id,
			body: kind === 'note' ? note : (item.status || 'No status') + ' → ' + status,
			created_at: new Date().toISOString()
		};
		try {
			await db
				.prepare(
					'INSERT INTO submission_reviews(id,item_id,reviewer_id,reviewer_name,kind,body,created_at) VALUES(?,?,?,?,?,?,?)'
				)
				.bind(
					crypto.randomUUID(),
					id,
					reviewer.id,
					entry.reviewer_name,
					kind,
					entry.body,
					entry.created_at
				)
				.run();
		} catch {
			error(
				503,
				kind === 'decision'
					? 'Monday saved this status, but the dashboard could not save the history entry. Refresh to see the new status.'
					: 'Could not save this note. Check review history before retrying.'
			);
		}
		return reply({ entry, status });
	} catch (cause) {
		handleFailure(cause);
	}
};
