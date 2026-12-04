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
function submit(fields: Record<string, string> | URLSearchParams) {
	const request = new Request('https://example.org/kiosk', {
		method: 'POST',
		body: new URLSearchParams(fields)
	});
	return actions.default({ platform, request } as unknown as Parameters<typeof actions.default>[0]);
}
afterEach(() => vi.restoreAllMocks());

it('returns only abbreviated eligible names and IDs', async () => {
	members();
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
