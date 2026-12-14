import {isVolunteerMember} from '$lib/auth/capabilities';
import { error, json } from '@sveltejs/kit';
import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import { ProjectEventRepository } from '$lib/server/db';
import { projectPhotoPath, canDisplayProjectPhoto } from '$lib/project-photo';
import { refreshPublishedShopifyEventPost } from '$lib/server/shopify/published-event-sync';
import { updatePublishedDiscordCover } from '$lib/server/discord/project-publishing';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, platform, locals }) => {
	const env = platform!.env;
	const project = await new ProjectEventRepository(env.DB).findById('project', params.projectId);
	if (!project) error(404);
	if (project.record.selectedPosterFileId !== params.fileId) {
		const context = await loadMemberContext({ env, session: locals.session });
		if(isVolunteerMember(context.member) && !project.openToVolunteers)error(404);
		if (project.adminOnly && !project.openToVolunteers && !context.viewerCapabilities.canManageProjects && !context.viewerCapabilities.isAdmin) error(404);
	}
	const image = await env.FINANCE_DRIVE.fetch('https://finance-drive.internal/project-image/' +
		encodeURIComponent(params.projectId) + '/' + encodeURIComponent(params.fileId));
	if (!image.ok || !canDisplayProjectPhoto(image.headers.get('content-type') || '')) error(404);
	return new Response(image.body, { headers: {
		'content-type': image.headers.get('content-type')!, 'cache-control': 'private, no-store'
	} });
};

export const POST: RequestHandler = async ({ params, platform, locals }) => {
	const env = platform!.env;
	requireProjectManager(await loadMemberContext({ env, session: locals.session }));
	const projects = new ProjectEventRepository(env.DB);
	const previous = await projects.findById('project', params.projectId);
	if (!previous) error(404);
	const file = await env.DB.prepare("SELECT mime_type FROM project_drive_files WHERE source='project' AND project_id=? AND id=?")
		.bind(params.projectId, params.fileId).first<{ mime_type: string }>();
	if (!file || !canDisplayProjectPhoto(file.mime_type)) error(400, 'Choose an uploaded project image.');
	const posterUrl = new URL(projectPhotoPath(params.projectId, params.fileId), env.DASHBOARD_URL).href;
	await env.DB.prepare("UPDATE project_event_records SET record_json=json_set(record_json,'$.selectedPosterFileId',?,'$.posterUrl',?) WHERE source='project' AND id=?")
		.bind(params.fileId, posterUrl, params.projectId).run();
	const event = await projects.findById('project', params.projectId);
	if (event) platform!.ctx.waitUntil(refreshPublishedShopifyEventPost({ env, previous, event }));
	const discordMessage = await updatePublishedDiscordCover(env, params.projectId, params.fileId);
	return json({ posterUrl, discordMessage });
};
