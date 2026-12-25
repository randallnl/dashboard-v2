import { afterEach, describe, expect, it, vi } from 'vitest';
import { memberCapabilities } from '$lib/auth/capabilities';
import { loadMemberContext, type MemberContext } from '$lib/server/auth/member-context';
import { RetailRepository } from '$lib/server/db/retail-repository';
import { GET, POST } from './+server';

vi.mock('$lib/server/auth/member-context', async (original) => ({
	...(await original<typeof import('$lib/server/auth/member-context')>()),
	loadMemberContext: vi.fn()
}));
afterEach(() => vi.restoreAllMocks());

function request(membershipType: string, action?: string, isViewingAs = false, complete = true) {
	vi.mocked(loadMemberContext).mockResolvedValueOnce({
		capabilities: memberCapabilities({ membershipType }),
		viewerCapabilities: memberCapabilities({
			membershipType: isViewingAs ? 'Admin' : membershipType
		}),
		isViewingAs,
		viewer: { id: 'member-1', preferredName: 'Lee' }
	} as MemberContext);
	const event = {
		locals: {},
		platform: { env: { DB: {} } },
		request: new Request(
			'https://example.org/api/admin/retail',
			action
				? {
						method: 'POST',
						body: JSON.stringify({ action, id: 'order', step: 'received', complete })
					}
				: {}
		)
	} as unknown as Parameters<typeof GET>[0];
	return action ? POST(event) : GET(event);
}
function mockOrders() {
	vi.spyOn(RetailRepository.prototype, 'list').mockResolvedValue([
		{
			id: 'order',
			title: 'Pins',
			notes: 'Private email',
			source: 'faire',
			brand: 'Maker',
			vendor_key: 'maker',
			item_count: 1,
			total: '$8',
			order_number: '123',
			created_at: '',
			updated_at: '',
			products: [],
			steps: {}
		}
	]);
	vi.spyOn(RetailRepository.prototype, 'listInstructions').mockResolvedValue([
		{
			id: 1,
			label: 'Intake',
			stepId: 'received',
			url: 'https://example.org/',
			updatedAt: '',
			updatedBy: ''
		}
	]);
}
describe('CoLab retail permissions', () => {
	it.each([
		'CoLab Member',
		'CoLab Only Membership',
		'General Membership(Retail + CoLab)',
		'General Membership (Retail + CoLab)',
		'Key Holder',
		'Keyholder',
		'Full CoLab + Retail Member'
	])('shows orders and instructions without original emails for %s', async (type) => {
		mockOrders();
		const response = await request(type);
		expect(await response.json()).toMatchObject({
			orders: [{ id: 'order', notes: '' }],
			instructions: [{ label: 'Intake' }]
		});
		expect(memberCapabilities({ membershipType: type }).isAdmin).toBe(false);
	});
	it.each([true, false])(
		'records checklist changes using the signed-in member and redacts the returned notes',
		async (complete) => {
			mockOrders();
			const step = vi.spyOn(RetailRepository.prototype, 'setStep').mockResolvedValue(true);
			const response = await request('CoLab Only Membership', 'step', false, complete);
			expect(step).toHaveBeenCalledWith('order', 'received', complete, 'member-1');
			expect(await response.json()).toMatchObject({ orders: [{ notes: '' }] });
		}
	);
	it.each(['create', 'sync-shopify', 'update', 'remove-product', 'instruction', 'delete'])(
		'keeps %s admin-only',
		async (action) => {
			await expect(request('CoLab Member', action)).rejects.toMatchObject({ status: 403 });
		}
	);
	it.each(['Volunteer', 'Retail Only Member', 'Unknown'])(
		'denies %s checklist access',
		async (type) => {
			await expect(request(type)).rejects.toMatchObject({ status: 403 });
			await expect(request(type, 'step')).rejects.toMatchObject({ status: 403 });
		}
	);
	it('previews only eligible member checklists without private notes or writes', async () => {
		mockOrders();
		await expect(request('Volunteer', undefined, true)).rejects.toMatchObject({ status: 403 });
		expect(await (await request('Key Holder', undefined, true)).json()).toMatchObject({
			orders: [{ notes: '' }]
		});
		await expect(request('Key Holder', 'step', true)).rejects.toMatchObject({ status: 403 });
		await expect(request('Admin', 'step', true)).rejects.toMatchObject({ status: 403 });
	});
	it('preserves admin access to intake notes', async () => {
		mockOrders();
		expect(await (await request('Admin')).json()).toMatchObject({
			orders: [{ notes: 'Private email' }]
		});
	});
});
