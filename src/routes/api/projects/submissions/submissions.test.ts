import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadMemberContext, type MemberContext } from '$lib/server/auth/member-context';
import { MondayClient } from '$lib/server/monday/client';
import { GET, POST } from './+server';

vi.mock('$lib/server/auth/member-context', async (original) => ({
	...(await original<typeof import('$lib/server/auth/member-context')>()),
	loadMemberContext: vi.fn()
}));
afterEach(() => vi.restoreAllMocks());

const item = {
	id: '12',
	name: 'Artist',
	board: { id: '18392355100' },
	group: { id: 'zine' },
	column_values: [
		{ id: 'status', text: 'New' },
		{ id: 'short_text_mkn8x6sw', text: 'they/them' },
		{
			id: 'upload_file_mkn8rpgw',
			files: [
				{
					name: 'print',
					asset: { file_extension: 'png', public_url: 'https://example.org/print.png' }
				},
				{ url: 'javascript:alert(1)' }
			]
		},
		{ id: 'file6qsxhl0v', files: [{ name: 'Poster', url: 'https://example.org/poster.pdf' }] }
	]
};
const board = {
	boards: [
		{
			groups: [{ id: 'zine', title: 'Zine' }],
			columns: [
				{
					id: 'status',
					settings: {
						labels: [
							{ id: 8, index: 1, label: 'Accepted' },
							{ id: 2, label: 'Old', is_deactivated: true },
							{ id: 3, label: '' }
						]
					}
				}
			]
		}
	]
};
function setup(
	admin = true,
	as = false,
	query = 'group=zine&item=12',
	membershipType = 'Key Holder'
) {
	vi.mocked(loadMemberContext).mockResolvedValueOnce({
		viewerCapabilities: { isAdmin: admin, canManageProjects: true },
		member: { id: as ? 'target' : '99', membershipType },
		capabilities: { isAdmin: admin && !as, canManageProjects: true },
		isViewingAs: as,
		viewer: { preferredName: 'Jo', id: '99' }
	} as MemberContext);
	const monday = vi
		.spyOn(MondayClient.prototype, 'request')
		.mockRejectedValue(new Error('Unexpected request'));
	const run = vi.fn().mockResolvedValue({ success: true, meta: { changes: 1 } });
	const first = vi.fn().mockResolvedValue({ id: '42' });
	const all = vi.fn().mockResolvedValue({ results: [] });
	const bind = vi.fn(() => ({ run, first, all }));
	const url = new URL('https://example.org/api/projects/submissions?' + query);
	function event(body?: unknown) {
		return {
			url,
			locals: {},
			platform: { env: { MONDAY_API_TOKEN: 'mock', DB: { prepare: () => ({ bind, all }) } } },
			request: new Request(
				url,
				body
					? {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify(body)
						}
					: {}
			)
		} as unknown as Parameters<typeof POST>[0];
	}
	return { monday, bind, run, event, first, all };
}
const decision = { kind: 'decision', expected: 'New', labelId: 8, label: 'Accepted' };
describe('project submission review', () => {
	it.each([
		[false, false],
		[true, true]
	])('blocks unauthorized reads and writes', async (manager, as) => {
		for (const handler of [GET, POST]) {
			const { monday, event } = setup(manager, as);
			await expect(handler(event())).rejects.toMatchObject({ status: 403 });
			expect(monday).not.toHaveBeenCalled();
		}
	});
	it.each(['Volunteer', 'Retail Only Member', 'Archive', 'Incomplete'])(
		'denies %s even with a volunteer assignment',
		async (type) => {
			const { event, all, monday } = setup(false, false, undefined, type);
			all.mockResolvedValueOnce({ results: [{ id: 'zine' }] });
			await expect(GET(event())).rejects.toMatchObject({ status: 403 });
			expect(all).not.toHaveBeenCalled();
			expect(monday).not.toHaveBeenCalled();
		}
	);
	it('limits the group picker to assigned projects without reading the board', async () => {
		const { all, bind, event, monday } = setup(false, false, '');
		const groups = [{ id: 'zine', title: 'Zine', projectId: '42' }];
		all.mockResolvedValueOnce({ results: groups });
		expect(await (await GET(event())).json()).toEqual({ groups, decisions: [] });
		expect(bind).toHaveBeenCalledWith('99', '');
		expect(monday).not.toHaveBeenCalled();
	});
	it('returns linked submission files without manager notes or Monday links', async () => {
		const { all, event, monday } = setup(false);
		all.mockResolvedValueOnce({ results: [{ id: 'zine' }] });
		monday.mockResolvedValueOnce({ items: [item] });
		expect(await (await GET(event())).json()).toMatchObject({
			submission: { name: 'Artist', samples: [{ name: 'print' }], mondayUrl: '' },
			history: []
		});
		expect(all).toHaveBeenCalledOnce();
	});
	it('blocks requests for other groups before reading Monday', async () => {
		const { all, event, monday } = setup(false);
		all.mockResolvedValueOnce({ results: [{ id: 'market' }] });
		await expect(GET(event())).rejects.toMatchObject({ status: 403 });
		expect(monday).not.toHaveBeenCalled();
	});
	it.each(['note', 'decision', 'link'])('denies assigned readers the %s action', async (kind) => {
		const { all, event, monday } = setup(
			false,
			false,
			kind === 'link' ? 'group=zine' : 'group=zine&item=12'
		);
		all.mockResolvedValueOnce({ results: [{ id: 'zine' }] });
		await expect(POST(event({ kind }))).rejects.toMatchObject({ status: 403 });
		expect(monday).not.toHaveBeenCalled();
	});
	it('uses the viewed member for preview access and omits review history', async () => {
		const { all, event, bind, monday } = setup(true, true);
		all.mockResolvedValueOnce({ results: [{ id: 'zine' }] });
		monday.mockResolvedValueOnce({ items: [item] });
		expect(await (await GET(event())).json()).toMatchObject({
			history: [],
			submission: { name: 'Artist', mondayUrl: '' }
		});
		expect(bind).toHaveBeenCalledWith('target', '');
		expect(all).toHaveBeenCalledOnce();
	});
	it('returns active Monday labels for admins', async () => {
		const { monday, event } = setup(true, false, '');
		monday.mockResolvedValueOnce(board);
		expect(await (await GET(event())).json()).toEqual({
			groups: [{ id: 'zine', title: 'Zine', projectId: '' }],
			decisions: [{ id: 8, label: 'Accepted' }]
		});
	});
	it('returns linked project IDs alongside current group titles', async () => {
		const { monday, event, all } = setup(true, false, '');
		monday.mockResolvedValueOnce(board);
		all.mockResolvedValueOnce({ results: [{ group_id: 'zine', project_id: '42' }] });
		expect(await (await GET(event())).json()).toMatchObject({
			groups: [{ id: 'zine', title: 'Zine', projectId: '42' }]
		});
	});
	it.each(['', '41'])(
		'links a verified group and workspace project without modifying Monday',
		async (expected) => {
			const { monday, event, bind, run } = setup(true, false, 'group=zine');
			monday.mockResolvedValueOnce(board);
			const response = await POST(event({ kind: 'link', projectId: '42', expected }));
			expect(await response.json()).toEqual({ projectId: '42' });
			expect(bind.mock.calls[1]).toEqual(
				expected ? ['42', 'Zine', 'zine', expected] : ['zine', 'Zine', '42']
			);
			expect(run).toHaveBeenCalledTimes(1);
			expect(monday).toHaveBeenCalledTimes(1);
			expect(monday.mock.calls[0][0]).toMatch(/^query/);
		}
	);
	it('unlinks only the expected project', async () => {
		const { monday, event, bind } = setup(true, false, 'group=zine');
		await POST(event({ kind: 'link', projectId: '', expected: '42' }));
		expect(bind).toHaveBeenCalledWith('zine', '42');
		expect(monday).not.toHaveBeenCalled();
	});
	it('rejects stale changes', async () => {
		const { event, run, monday } = setup(true, false, 'group=zine');
		monday.mockResolvedValueOnce(board);
		run.mockResolvedValueOnce({ meta: { changes: 0 } });
		await expect(
			POST(event({ kind: 'link', projectId: '42', expected: '41' }))
		).rejects.toMatchObject({ status: 409 });
	});
	it.each(['zine', 'missing'])('rejects missing projects and missing groups', async (group) => {
		const { monday, event, first, run } = setup(true, false, 'group=' + group);
		monday.mockResolvedValueOnce(board);
		first.mockResolvedValueOnce(null);
		await expect(
			POST(event({ kind: 'link', projectId: '42', expected: '' }))
		).rejects.toMatchObject({ status: 404 });
		expect(run).not.toHaveBeenCalled();
	});
	it('paginates only the chosen group, returning minimal applicant data', async () => {
		const { monday, event } = setup(true, false, 'group=zine');
		monday
			.mockResolvedValueOnce({
				boards: [{ groups: [{ items_page: { cursor: 'next', items: [item] } }] }]
			})
			.mockResolvedValueOnce({
				next_items_page: {
					cursor: null,
					items: [item, { ...item, id: '13' }, { ...item, id: '14', group: { id: 'other' } }]
				}
			});
		expect(await (await GET(event())).json()).toEqual({
			items: ['12', '13'].map((id) => ({ id, name: 'Artist', status: 'New' }))
		});
		expect(monday.mock.calls[1][1]).toEqual({ cursor: 'next' });
	});
	it('loads file previews and links without caching applicant details', async () => {
		const { monday, event } = setup();
		monday.mockResolvedValueOnce({ items: [item] });
		const response = await GET(event());
		expect(response.headers.get('cache-control')).toContain('no-store');
		expect(await response.json()).toMatchObject({
			submission: {
				pronouns: 'they/them',
				samples: [{ image: true, url: 'https://example.org/print.png' }],
				promo: [{ image: false, name: 'Poster' }]
			},
			history: []
		});
	});
	it.each([{ board: { id: 'other' } }, { group: { id: 'market' } }])(
		'rejects unrelated records before reading history',
		async (change) => {
			const { monday, event, bind } = setup();
			monday.mockResolvedValueOnce({ items: [{ ...item, ...change }] });
			await expect(GET(event())).rejects.toMatchObject({ status: 404 });
			expect(bind).not.toHaveBeenCalled();
		}
	);
	it('saves signed dashboard notes without mutating Monday', async () => {
		const { monday, event, bind } = setup();
		monday.mockResolvedValueOnce({ items: [item] });
		await POST(event({ kind: 'note', body: ' Nice print ', reviewer_name: 'Other' }));
		expect(bind).toHaveBeenCalledWith(
			expect.any(String),
			'12',
			'99',
			'Jo',
			'note',
			'Nice print',
			expect.any(String)
		);
		expect(monday).toHaveBeenCalledTimes(1);
		expect(monday.mock.calls[0][0]).toMatch(/^query/);
	});
	it.each([{ expected: 'Waiting' }, { label: 'Renamed' }, { labelId: 2 }])(
		'rejects stale or unrecognized decisions',
		async (change) => {
			const { monday, event, bind } = setup();
			monday.mockResolvedValueOnce({ items: [item] }).mockResolvedValueOnce(board);
			await expect(POST(event({ ...decision, ...change }))).rejects.toMatchObject({ status: 409 });
			expect(bind).not.toHaveBeenCalled();
			expect(monday.mock.calls.every(([q]) => q.startsWith('query'))).toBe(true);
		}
	);
	it('uses the stable label ID, verifies the returned status and logs the decision', async () => {
		const { monday, event, bind } = setup();
		monday
			.mockResolvedValueOnce({ items: [item] })
			.mockResolvedValueOnce(board)
			.mockResolvedValueOnce({
				change_multiple_column_values: {
					id: '12',
					column_values: [{ id: 'status', text: 'Accepted' }]
				}
			});
		await POST(event(decision));
		expect(monday.mock.calls[2][1]).toEqual({
			board: item.board.id,
			item: '12',
			values: JSON.stringify({ status: { index: 8 } })
		});
		expect(bind).toHaveBeenCalledWith(
			expect.any(String),
			'12',
			'99',
			'Jo',
			'decision',
			'New → Accepted',
			expect.any(String)
		);
	});
});

it('shows only aggregate counts of linked, unreviewed submissions to admins', async () => {
	const { all, event, monday } = setup(true, false, 'attention=1');
	all
		.mockResolvedValueOnce({ results: [{ group_id: 'zine', project_id: '42' }] })
		.mockResolvedValueOnce({ results: [{ item_id: '13' }] });
	const items = [
		item,
		{ ...item, id: '13' },
		{ ...item, id: '14', column_values: [{ id: 'status', text: 'Accepted' }] }
	];
	monday.mockResolvedValueOnce({ boards: [{ groups: [{ items_page: { cursor: null, items } }] }] });
	expect(await (await GET(event())).json()).toEqual({
		counts: [{ projectId: '42', group: 'zine', count: 1 }],
		partial: false
	});
});

it('does not expose other projects’ review counts to assigned reviewers', async () => {
	const { all, event, monday } = setup(false, false, 'attention=1');
	all.mockResolvedValueOnce({ results: [{ id: 'zine' }] });
	await expect(GET(event())).rejects.toMatchObject({ status: 403 });
	expect(monday).not.toHaveBeenCalled();
});
