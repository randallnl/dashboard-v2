const announcementChannel = '1171520065586348063';
const maxCoverBytes = 8 * 1024 * 1024;

export async function projectCover(
	env: App.Platform['env'],
	projectId: string,
	record: Record<string, unknown>
) {
	const file = record.selectedPosterFileId;
	let image: Response;
	if (typeof file === 'string' && file) {
		image = await env.FINANCE_DRIVE.fetch(
			'https://finance-drive.internal/project-image/' +
				encodeURIComponent(projectId) +
				'/' +
				encodeURIComponent(file)
		);
	} else {
		if (!record.posterUrl) return undefined;
		const url = new URL(String(record.posterUrl));
		if (url.protocol !== 'https:') throw new Error('Invalid poster URL');
		image = await fetch(url, { signal: AbortSignal.timeout(15000) });
	}

	const mime = image.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	if (!image.ok || !image.body || !mime || !['image/jpeg', 'image/png', 'image/gif'].includes(mime))
		throw new Error('Unsupported poster');
	const reader = image.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > maxCoverBytes) {
			await reader.cancel();
			throw new Error('Poster too large');
		}
		chunks.push(value);
	}
	if (!size) throw new Error('Empty poster');
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.length;
	}
	const encoded = [];
	// Encode whole groups of three bytes so only the final chunk needs padding.
	for (let i = 0; i < bytes.length; i += 24576) {
		encoded.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
	}
	return `data:${mime};base64,${encoded.join('')}`;
}

export async function updatePublishedDiscordCover(
	env: App.Platform['env'],
	projectId: string,
	fileId: string
): Promise<string> {
	try {
		const published = await env.DB.prepare(
			'SELECT guild_id, event_id FROM project_discord_events WHERE project_id=? AND event_id IS NOT NULL'
		)
			.bind(projectId)
			.first<{ guild_id: string; event_id: string }>();
		if (!published) return '';
		const token = env.DISCORD_BOT_TOKEN?.trim();
		if (!token) return 'Configure the Discord bot token to update the event cover.';
		const image = await projectCover(env, projectId, { selectedPosterFileId: fileId });
		const response = await fetch(
			`https://discord.com/api/v10/guilds/${published.guild_id}/scheduled-events/${published.event_id}`,
			{
				method: 'PATCH',
				headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
				body: JSON.stringify({ image })
			}
		);
		if (response.ok) return 'Discord event cover updated.';
		if (response.status === 404) return 'Discord could not find the linked event.';
		if (response.status === 403)
			return 'Discord denied access. Check the bot’s event permissions, then retry the cover update.';
		return `Discord returned ${response.status}. Retry the cover update.`;
	} catch (cause) {
		if (
			cause instanceof Error &&
			['Unsupported poster', 'Poster too large', 'Empty poster'].includes(cause.message)
		)
			return 'Discord needs a readable JPEG, PNG or GIF up to 8 MiB. Choose another poster or retry the cover update.';
		return 'Could not confirm the Discord cover update. Retry the cover update.';
	}
}

export async function announceEvent(
	db: D1Database,
	token: string,
	projectId: string,
	title: string,
	guild: string,
	event: string
) {
	const url = `https://discord.com/events/${guild}/${event}`;
	const prior = await db
		.prepare('SELECT announcement_id FROM project_discord_events WHERE project_id=?')
		.bind(projectId)
		.first<{ announcement_id: string | null }>();
	if (prior?.announcement_id) return { url, announced: true };
	try {
		const response = await fetch(
			`https://discord.com/api/v10/channels/${announcementChannel}/messages`,
			{
				method: 'POST',
				headers: { authorization: `Bot ${token}`, 'content-type': 'application/json' },
				body: JSON.stringify({
					content: `${title.slice(0, 100)}\n${url}`,
					allowed_mentions: { parse: [] },
					nonce: event,
					enforce_nonce: true
				})
			}
		);
		if (!response.ok)
			return {
				url,
				announced: false,
				message: `The event is saved. Discord returned ${response.status} for the channel post. Check View Channel and Send Messages, then retry.`
			};
		const { id } = (await response.json()) as { id: string };
		await db
			.prepare('UPDATE project_discord_events SET announcement_id=? WHERE project_id=?')
			.bind(id, projectId)
			.run();
		return { url, announced: true };
	} catch {
		return {
			url,
			announced: false,
			message: 'The event is saved. Check the Discord channel before retrying the post.'
		};
	}
}
