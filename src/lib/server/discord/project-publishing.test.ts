import { afterEach, expect, it, vi } from 'vitest';
import { updatePublishedDiscordCover } from './project-publishing';

function setup(published: boolean, status = 200) {
	const discord = vi.fn().mockResolvedValue(new Response(null, { status }));
	vi.stubGlobal('fetch', discord);
	const drive = vi.fn().mockResolvedValue(
		new Response(new Uint8Array([1, 2, 3]), {
			headers: { 'content-type': 'image/png' }
		})
	);
	const first = vi.fn().mockResolvedValue(published ? { guild_id: '11', event_id: '22' } : null);
	const env = {
		DB: { prepare: () => ({ bind: () => ({ first }) }) },
		FINANCE_DRIVE: { fetch: drive },
		DISCORD_BOT_TOKEN: 'test'
	} as unknown as App.Platform['env'];
	return { env, discord, drive };
}

afterEach(() => vi.unstubAllGlobals());

it('updates only the cover on the linked event', async () => {
	const { env, discord } = setup(true);
	expect(await updatePublishedDiscordCover(env, 'project', 'photo')).toBe(
		'Discord event cover updated.'
	);
	expect(discord).toHaveBeenCalledTimes(1);
	expect(discord).toHaveBeenCalledWith(
		'https://discord.com/api/v10/guilds/11/scheduled-events/22',
		expect.objectContaining({
			method: 'PATCH',
			body: JSON.stringify({ image: 'data:image/png;base64,AQID' })
		})
	);
});

it('skips image retrieval and Discord for an unpublished project', async () => {
	const { env, drive, discord } = setup(false);
	expect(await updatePublishedDiscordCover(env, 'project', 'photo')).toBe('');
	expect(drive).not.toHaveBeenCalled();
	expect(discord).not.toHaveBeenCalled();
});

it('reports Discord permission failures after the project poster is saved', async () => {
	const { env } = setup(true, 403);
	expect(await updatePublishedDiscordCover(env, 'project', 'photo')).toContain(
		'Discord denied access'
	);
});
