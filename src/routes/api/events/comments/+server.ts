import { isCommunityEvent } from '$lib/community-consent';
import { deliverMentions } from '$lib/server/comment-mentions';
import { memberCapabilities } from '$lib/auth/capabilities';
import { canViewProject } from '$lib/server/project-access';
import { loadMemberContext, requireWritableMemberView } from '$lib/server/auth/member-context';
import { CommentRepository, ProjectEventRepository } from '$lib/server/db';
import { coveredByLabel } from '$lib/server/monday/shifts';
import type { MemberContext } from '$lib/server/auth/member-context';
import type { ProjectEventRecord, ProjectEventSource } from '$lib/types/domain';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

async function requestedRecord(
	env: Env,
	context: MemberContext,
	source: string,
	eventId: string
): Promise<ProjectEventRecord> {
	if ((source !== 'project' && source !== 'community') || !eventId) {
		error(400, 'A valid project or event is required.');
	}
	const record = await new ProjectEventRepository(env.DB).findById(
		source as ProjectEventSource,
		eventId
	);
	if (!record || !(await canViewProject(env.DB, record, context.member, context.capabilities))) {
		error(404, 'Project or event not found.');
	}
	if (context.capabilities.isRetailOnly && isCommunityEvent(record)) {
		error(403, 'This event is not included with this membership.');
	}
	return record;
}

export const GET: RequestHandler = async ({ locals, platform, url }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	const record = await requestedRecord(
		env,
		context,
		url.searchParams.get('source') ?? '',
		url.searchParams.get('eventId')?.trim() ?? ''
	);
	const comments = await new CommentRepository(env.DB).list(record.source, record.id);
	const tagAccess =
		record.source === 'project' &&
		context.viewerCapabilities.canManageProjects &&
		!context.isViewingAs
			? (
					await env.DB.prepare(
						`SELECT t.member_id AS id,m.preferred_name AS name FROM project_tag_access t JOIN member_directory m ON m.id=t.member_id WHERE t.project_id=? ORDER BY m.preferred_name`
					)
						.bind(record.id)
						.all<{ id: string; name: string }>()
				).results
			: undefined;
	return json({ comments, tagAccess }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireWritableMemberView(context);
	const body = (await request.json().catch(() => null)) as {
		source?: unknown;
		eventId?: unknown;
		body?: unknown;
		mentionIds?: unknown;
	} | null;
	const source = typeof body?.source === 'string' ? body.source : '';
	const eventId = typeof body?.eventId === 'string' ? body.eventId.trim() : '';
	const commentBody = typeof body?.body === 'string' ? body.body.trim() : '';
	if (!commentBody || commentBody.length > 2000) {
		error(400, 'Comment must be between 1 and 2,000 characters.');
	}
	const record = await requestedRecord(env, context, source, eventId);
	const requestedMentionIds = Array.isArray(body?.mentionIds)
		? body.mentionIds.filter((id): id is string => typeof id === 'string')
		: [];
	const ids = [...new Set(requestedMentionIds)];
	const members = ids.length
		? (
				await env.DB.prepare(
					'SELECT id,preferred_name AS preferredName,membership_type AS membershipType FROM member_directory WHERE id IN (SELECT value FROM json_each(?))'
				)
					.bind(JSON.stringify(ids))
					.all<{ id: string; preferredName: string; membershipType: string }>()
			).results
		: [];
	const byId = new Map(members.map((m) => [m.id, m]));
	const mentions = ids.flatMap((id) => {
		const member = byId.get(id);
		if (!member || member.id === context.viewer.id) return [];
		const label = coveredByLabel(member.preferredName);
		return commentBody
			.split('@' + label)
			.slice(1)
			.some((rest) => !rest || /^[\s.,!?;:)]/u.test(rest))
			? [{ id: member.id, label }]
			: [];
	});
	if (mentions.length !== ids.length)
		error(400, 'One or more tags changed. Select each member again.');
	const mentionLabels = mentions.map((m) => m.label);
	const grantMemberIds =
		record.source === 'project' && context.viewerCapabilities.canManageProjects
			? mentions.map((m) => m.id)
			: [];
	const notifyMemberIds = [...grantMemberIds];
	if (!grantMemberIds.length) {
		for (const member of members) {
			const caps = memberCapabilities(member);
			if (isCommunityEvent(record) && caps.isRetailOnly) continue;
			if (await canViewProject(env.DB, record, member, caps)) notifyMemberIds.push(member.id);
		}
	}
	const comment = await new CommentRepository(env.DB).create({
		id: crypto.randomUUID(),
		source: record.source,
		eventId: record.id,
		memberId: context.viewer.id,
		authorLabel: coveredByLabel(context.viewer.preferredName),
		grantMemberIds,
		notifyMemberIds,
		body: commentBody,
		mentionLabels,
		createdAt: new Date().toISOString()
	});
	if (notifyMemberIds.length)
		platform!.ctx.waitUntil(
			deliverMentions(env, comment.id).catch(() =>
				console.error('Mention delivery deferred to scheduled retry.')
			)
		);
	return json(
		{ comment, skipped: ids.length - notifyMemberIds.length },
		{ status: 201, headers: { 'cache-control': 'private, no-store' } }
	);
};
