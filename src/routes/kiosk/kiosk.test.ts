import { afterEach, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server';
import { MemberDirectory } from '$lib/server/monday/members';
import { MondayClient } from '$lib/server/monday/client';
import type { Member } from '$lib/types/domain';

const platform = { env: { MONDAY_API_TOKEN: 'test' } };
function members() {
	vi.spyOn(MemberDirectory.prototype, 'list').mockResolvedValue([
		{
			id: '1',
			preferredName: 'Sam Example',
			membershipType: 'Key Holder',
			email: 'private@example.org'
		},
		{ id: '2', preferredName: 'Other Person', membershipType: 'Retail Only' },
		{ id: '3', preferredName: 'Alex Example', membershipType: 'Admin' },
		{ id: '4', preferredName: 'Vic Example', membershipType: 'Volunteer' }
	] as Member[]);
}
const recordCheckin = vi.fn(() => ({ run: async () => ({ success: true }) }));
function submit(fields: Record<string, string> | URLSearchParams) {
	const request = new Request('https://example.org/kiosk', {
		method: 'POST',
		body: new URLSearchParams(fields)
	});
	return actions.default({ platform: { env: { ...platform.env, DB: { prepare: () => ({ bind: recordCheckin }) } } }, request } as unknown as Parameters<typeof actions.default>[0]);
}
afterEach(() => { vi.restoreAllMocks(); recordCheckin.mockClear(); });

it('returns only abbreviated eligible names and IDs', async () => {
	members();
	vi.spyOn(MondayClient.prototype, 'request').mockResolvedValue({ boards: [] });
	expect(
		await load({ platform, setHeaders: vi.fn() } as unknown as Parameters<typeof load>[0])
	).toMatchObject({
		members: [
			{ label: 'Alex E.', id: '3' },
			{ label: 'Sam E.', id: '1' },
			{ label: 'Vic E.', id: '4' }
		]
	});
});

it.each(['member', 'guest', 'feedback'])(
	'writes %s to the existing activity board',
	async (mode) => {
		members();
		const write = vi
			.spyOn(MondayClient.prototype, 'request')
			.mockResolvedValue({ create_item: { id: '3' } });
		expect(
			await submit({
				mode,
				name: 'Guest',
				email: 'guest@example.org',
				activity: mode === 'feedback' ? 'Snack Requests' : 'Hosting',
				memberId: '1',
				notes: 'Test'
			})
		).toEqual({ saved: true });
		if (mode === 'feedback') expect(recordCheckin).not.toHaveBeenCalled();
		else expect(recordCheckin).toHaveBeenCalledWith('3', mode === 'guest' ? 'A guest checked in.' : 'Member check-in · Hosting', mode === 'guest' ? 'Guest' : 'Sam E.');
		const variables = write.mock.calls[0][1];
		expect(variables.board).toBe('18408298018');
		expect(JSON.parse(String(variables.values))).toMatchObject({
			text_mm34jrzj: mode === 'guest' ? 'Guest | Guest' : 'Sam E. | Member ID: 1',
			long_texta8lzlxn7: mode === 'feedback' ? 'Test' : ''
		});
	}
);

it('requires confirmation from Monday before showing success', async () => {
	vi.spyOn(MondayClient.prototype, 'request').mockResolvedValue({});
	expect(
		await submit({
			mode: 'feedback',
			activity: 'Snack Requests',
			memberId: 'Not Listed',
			notes: 'Test'
		})
	).toMatchObject({
		status: 502
	});
});

it('writes multiple activities to one dropdown and allows missing labels', async () => {
	const write = vi
		.spyOn(MondayClient.prototype, 'request')
		.mockResolvedValue({ create_item: { id: '5' } });
	const fields = new URLSearchParams({
		mode: 'member',
		memberId: 'Not Listed',
		activity: 'Hosting'
	});
	fields.append('activity', 'Cleaned Tables');
	expect(await submit(fields)).toEqual({ saved: true });
	const [mutation, variables] = write.mock.calls[0];
	expect(mutation).toContain('create_labels_if_missing:true');
	expect(JSON.parse(String(variables.values)).dropdown_mm9q4f28.labels).toEqual([
		'Hosting',
		'Cleaned Tables'
	]);
});

it('rejects multiple feedback categories', async () => {
	const fields = new URLSearchParams({
		mode: 'feedback',
		memberId: 'Not Listed',
		notes: 'Test',
		activity: 'Snack Requests'
	});
	fields.append('activity', 'Opportunities');
	expect(await submit(fields)).toMatchObject({ status: 400 });
});

it('only exposes announcement text and keeps check-in available if the feed fails', async () => {
	members();
	const items = [
		'Member Announcement',
		'New Tool Announcement',
		'Snack Requests',
		'Member Announcement, Other'
	].map((label, index) => ({
		id: String(index),
		name: 'Private submitter',
		column_values: [
			{ id: 'dropdown_mm9q4f28', text: label },
			{ id: 'long_texta8lzlxn7', text: 'Notice' }
		]
	}));
	const api = vi
		.spyOn(MondayClient.prototype, 'request')
		.mockResolvedValue({ boards: [{ items_page: { items } }] });
	const read = () =>
		load({ platform, setHeaders: vi.fn() } as unknown as Parameters<typeof load>[0]);
	const page = await read();
	expect(await page?.announcements).toEqual(
		['New Tool Announcement', 'Member Announcement'].map((label) => ({
			label,
			body: 'Notice',
			date: ''
		}))
	);
	api.mockRejectedValue(new Error('Offline'));
	const unavailable = await read();
	expect(await unavailable?.announcements).toBeNull();
	expect(unavailable?.members).toHaveLength(3);
});

it('requests non-admin events and exposes only CoLab event summaries', async () => {
	members();
	vi.spyOn(MondayClient.prototype, 'request').mockResolvedValue({ boards: [] });
	const { ProjectEventRepository } = await import('$lib/server/db');
	const records = ['CoLab', '', 'Elsewhere'].map((location, i) => ({
		location,
		title: 'Workshop',
		dateValue: '2030-01-01',
		record: { description: i === 1 ? 'Hosted by COLAB' : '', private: 'hidden' }
	}));
	const list = vi
		.spyOn(ProjectEventRepository.prototype, 'list')
		.mockResolvedValue(
			records as unknown as Awaited<ReturnType<InstanceType<typeof ProjectEventRepository>['list']>>
		);
	const page = await load({
		platform: { env: { ...platform.env, DB: {} } },
		setHeaders: vi.fn()
	} as unknown as Parameters<typeof load>[0]);
	expect(list).toHaveBeenCalledWith({
		fromDate: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
		includeAdminOnly: false
	});
	expect(await page?.events).toEqual(
		['CoLab', ''].map((location) => ({ location, title: 'Workshop', date: '2030-01-01' }))
	);
});
