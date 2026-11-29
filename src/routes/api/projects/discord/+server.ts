import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import { ProjectEventRepository } from '$lib/server/db';

import { discordConfigValue } from '$lib/server/discord/interactions';

import { announceEvent, projectCover } from '$lib/server/discord/project-publishing';

async function eventGuild(env: App.Platform['env'], token: string) {
	const configured = env.DISCORD_GUILD_ID?.trim();
	if (configured) {
		if (!/^\d+$/.test(configured)) error(503, 'Check the configured Discord server ID.');
		return configured;
	}
	const channel = await discordConfigValue(env.COLAB_DISCORD_CHANNEL_ID);
	if (!channel || !/^\d+$/.test(channel)) error(503, 'Configure the CoLab Discord channel first.');
	const response = await fetch(`https://discord.com/api/v10/channels/${channel}`, {
		headers: { authorization: `Bot ${token}` }
	});
	if (!response.ok) error(502, 'Discord could not read the CoLab channel. Check bot access.');
	const { guild_id } = (await response.json()) as { guild_id?: string };
	if (!guild_id || !/^\d+$/.test(guild_id))
		error(502, 'The CoLab channel must belong to a Discord server.');
	return guild_id;
}

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const env = platform!.env;
	requireProjectManager(await loadMemberContext({ session: locals.session, env }));
	const token = env.DISCORD_BOT_TOKEN?.trim();
	if (!token) error(503, 'Configure the Discord bot token first.');
	const form = await request.formData();
	const field = (name: string) => String(form.get(name) ?? '').trim();
	const projectId = field('projectId');
	const project = await new ProjectEventRepository(env.DB).findById('project', projectId);
	if (!project) error(404, 'Project not found.');
	if (field('action') === 'announce') {
		const saved = await env.DB.prepare(
			'SELECT guild_id,event_id FROM project_discord_events WHERE project_id=?'
		)
			.bind(projectId)
			.first<{ guild_id: string; event_id: string | null }>();
		if (!saved?.event_id) error(409, 'Create the Discord event first.');
		return json(
			await announceEvent(env.DB, token, projectId, project.title, saved.guild_id, saved.event_id)
		);
	}
	const start = Date.parse(field('start'));
	const end = Date.parse(field('end'));
	const location = field('location');
	if (!(start > Date.now() && end > start) || !location || location.length > 100)
		error(400, 'Choose a future start, a later end, and a location of up to 100 characters.');
	const registration = String(project.record.registrationUrl || '');
	const link = /^https?:\/\//i.test(registration) && registration.length < 990 ? registration : '';
	const description = [String(project.record.description || '').slice(0, 998 - link.length), link]
		.filter(Boolean)
		.join('\n\n');
	const guild = await eventGuild(env, token);
	const image =
		field('omitCover') === 'yes'
			? undefined
			: await projectCover(env, projectId, project.record).catch(() =>
					error(
						422,
						'The public poster could not be loaded as a Discord cover. Choose an accessible JPEG, PNG or GIF up to 8 MiB, or uncheck the cover option and retry.'
					)
				);
	const claim = await env.DB.prepare(
		'INSERT OR IGNORE INTO project_discord_events(project_id,guild_id) VALUES (?,?)'
	)
		.bind(projectId, guild)
		.run();
	if (!claim.meta.changes)
		error(
			409,
			'This project already has a Discord publishing record. Refresh the project to view it.'
		);
	const response = await fetch(`https://discord.com/api/v10/guilds/${guild}/scheduled-events`, {
		method: 'POST',
		headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
		body: JSON.stringify({
			name: project.title.slice(0, 100),
			image,
			description: description || undefined,
			entity_type: 3,
			privacy_level: 2,
			entity_metadata: { location },
			scheduled_start_time: new Date(start).toISOString(),
			scheduled_end_time: new Date(end).toISOString()
		})
	});
	if (!response.ok) {
		if (response.status >= 400 && response.status < 500)
			await env.DB.prepare(
				'DELETE FROM project_discord_events WHERE project_id=? AND event_id IS NULL'
			)
				.bind(projectId)
				.run();
		const detail = (await response.json().catch(() => null)) as {
			code?: number;
			message?: string;
		} | null;
		const code = typeof detail?.code === 'number' ? ` (code ${detail.code})` : '';
		const reason = typeof detail?.message === 'string' ? detail.message.slice(0, 200) : '';
		let guidance = '';
		if (detail?.code === 50001) guidance = 'Check that the bot is installed in the target server.';
		else if (detail?.code === 50013 || response.status === 403)
			guidance =
				'Check the bot role’s Create Events permission in Discord Server Settings → Roles.';
		error(
			502,
			[`Discord returned ${response.status}${code}.`, reason, guidance].filter(Boolean).join(' ')
		);
	}
	const { id } = (await response.json()) as { id: string };
	await env.DB.prepare('UPDATE project_discord_events SET event_id=? WHERE project_id=?')
		.bind(id, projectId)
		.run();
	return json(await announceEvent(env.DB, token, projectId, project.title, guild, id));
};
