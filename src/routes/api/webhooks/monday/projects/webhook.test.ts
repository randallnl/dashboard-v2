import { afterEach, expect, it, vi } from 'vitest';
import { POST } from './+server';
import { MondayClient } from '$lib/server/monday/client';
import { COMMUNITY_BOARD_ID, PROJECT_BOARD_ID } from '$lib/server/monday/events';
import { ProjectEventRepository } from '$lib/server/db';
import * as sync from '$lib/server/events/sync';

afterEach(() => vi.restoreAllMocks());

function callback(
	event: Record<string, unknown>,
	path = '/api/webhooks/monday/projects/test-token'
) {
	const url = new URL(path, 'https://example.org');
	const waitUntil = vi.fn();
	const env = { MONDAY_PROJECT_WEBHOOK_SECRET: 'test-token', MONDAY_API_TOKEN: 'test', DB: {} };
	const request = new Request(url, { method: 'POST', body: JSON.stringify({ event }) });
	const response = POST({
		url,
		request,
		platform: { env, ctx: { waitUntil } }
	} as unknown as Parameters<typeof POST>[0]);
	return { response, env, waitUntil };
}
it.each(['create_pulse', 'update_column_value'])(
	'syncs only the community submission on %s',
	async (type) => {
		const projectSync = vi.spyOn(sync, 'syncProjectEventsFromMonday');
		const monday = vi.spyOn(MondayClient.prototype, 'request').mockResolvedValue({
			items: [
				{
					id: '42',
					board: { id: COMMUNITY_BOARD_ID },
					name: 'Print night',
					column_values: [
						{ id: 'date_Mjj7b71V', value: '{"date":"2027-09-04"}', text: '' },
						{ id: 'status_mkmxzk3x', text: type === 'create_pulse' ? '' : 'Approved', value: null }
					]
				}
			]
		});
		vi.spyOn(ProjectEventRepository.prototype, 'findById').mockResolvedValue(null);
		const save = vi.spyOn(ProjectEventRepository.prototype, 'upsert').mockResolvedValue(undefined);
		const { response, waitUntil } = callback({
			boardId: Number(COMMUNITY_BOARD_ID),
			pulseId: 42,
			type
		});
		expect((await response).status).toBe(202);
		await waitUntil.mock.calls[0][0];
		expect(monday).toHaveBeenCalledWith(
			expect.stringContaining('query CommunitySubmission'),
			expect.objectContaining({ itemId: '42' })
		);
		expect(save).toHaveBeenCalledWith(
			expect.objectContaining({
				source: 'community',
				id: '42',
				status: type === 'create_pulse' ? 'Pending' : 'Approved'
			})
		);
		expect(projectSync).not.toHaveBeenCalled();
	}
);
it('refuses to import an item from a different board', async () => {
	vi.spyOn(MondayClient.prototype, 'request').mockResolvedValue({
		items: [{ id: '42', board: { id: PROJECT_BOARD_ID } }]
	});
	const save = vi.spyOn(ProjectEventRepository.prototype, 'upsert');
	const { response, waitUntil } = callback({ boardId: COMMUNITY_BOARD_ID, itemId: '42' });
	await response;
	await waitUntil.mock.calls[0][0];
	expect(save).not.toHaveBeenCalled();
});
it('keeps project sync and query tokens working', async () => {
	const projectSync = vi
		.spyOn(sync, 'syncProjectEventsFromMonday')
		.mockResolvedValue({ count: 1, failed: 0, comments: 0, syncedAt: '' });
	const { response, env } = callback(
		{ boardId: PROJECT_BOARD_ID },
		'/api/webhooks/monday/projects?token=test-token'
	);
	expect((await response).status).toBe(202);
	expect(projectSync).toHaveBeenCalledWith(env);
});
it('ignores unrelated boards and requires the token for community submissions', async () => {
	const other = callback({ boardId: '123' });
	expect((await other.response).status).toBe(204);
	expect(other.waitUntil).not.toHaveBeenCalled();
	const invalid = callback({ boardId: COMMUNITY_BOARD_ID }, '/api/webhooks/monday/projects/wrong');
	await expect(invalid.response).rejects.toMatchObject({ status: 401 });
	expect(invalid.waitUntil).not.toHaveBeenCalled();
});
