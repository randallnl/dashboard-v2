import { afterEach, expect, it, vi } from 'vitest';
import {
	linkedPage,
	publicPage,
	performanceReport,
	performanceRow,
	publishFacebook
} from './meta-performance';
const account = { id: '11', name: 'studio', token: 'test-only' };
afterEach(() => {
	vi.unstubAllGlobals();
});
it('uses only the Page linked to the connected account and never returns its token to the client', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn().mockResolvedValue(
			Response.json({
				data: [
					{
						id: '1',
						name: 'Other',
						instagram_business_account: { id: '12' },
						access_token: 'unrelated'
					},
					{
						id: '2',
						name: 'Creative space',
						instagram_business_account: { id: '11' },
						access_token: 'test-page'
					}
				]
			})
		)
	);
	const page = await linkedPage(account);
	expect(page.token).toBe('test-page');
	expect(publicPage(page)).toEqual({ id: '2', name: 'Creative space' });
});
it('does not substitute an unrelated Facebook Page', async () => {
	vi.stubGlobal(
		'fetch',
		vi
			.fn()
			.mockResolvedValue(
				Response.json({ data: [{ id: '1', name: 'Other', access_token: 'test' }] })
			)
	);
	await expect(linkedPage(account)).rejects.toMatchObject({ status: 409 });
});
it('keeps zero separate from unavailable metrics and prefers native interaction totals', () => {
	expect(
		performanceRow(
			{
				id: 'a',
				like_count: 0,
				insights: {
					data: [
						{ name: 'reach', values: [{ value: 0 }] },
						{ name: 'total_interactions', total_value: { value: 13 } }
					]
				}
			},
			false
		)
	).toMatchObject({ reach: 0, views: null, reactions: 0, interactions: 13 });
});
it('aggregates Page interactions separately from unique viewers', () => {
	expect(
		performanceRow(
			{
				id: 'a',
				reactions: { summary: { total_count: 10 } },
				comments: { summary: { total_count: 2 } },
				shares: { count: 1 },
				insights: { data: [{ name: 'post_total_media_view_unique', values: [{ value: 80 }] }] }
			},
			true
		)
	).toMatchObject({ reach: 80, interactions: 13, saves: null });
});
it('still lists posts when insights are denied', async () => {
	const request = vi
		.fn()
		.mockResolvedValueOnce(new Response(null, { status: 403 }))
		.mockResolvedValueOnce(
			Response.json({ data: [{ id: '1', caption: 'Hello', like_count: 10 }] })
		);
	vi.stubGlobal('fetch', request);
	expect(await performanceReport(account, false)).toMatchObject({
		partial: true,
		rows: [{ reactions: 10, reach: null, interactions: null }]
	});
	expect(request.mock.calls[0][0].href).not.toContain(account.token);
});
it.each([false, true])(
	'publishes a confirmed caption using the appropriate Page endpoint (photo: %s)',
	async (photo) => {
		const request = vi.fn().mockResolvedValue(Response.json({ id: '12', post_id: '11_12' }));
		vi.stubGlobal('fetch', request);
		expect(
			await publishFacebook(
				account,
				'Caption',
				photo ? new Blob(['demo'], { type: 'image/png' }) : undefined
			)
		).toBe('https://www.facebook.com/11_12');
		const [url, options] = request.mock.calls[0];
		expect(url.endsWith(photo ? '/photos' : '/feed')).toBe(true);
		expect(options.body.get('message')).toBe('Caption');
		expect(options.body.has('source')).toBe(photo);
	}
);
