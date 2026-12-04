import { expect, it, vi } from 'vitest';
import { POST, GET } from '../../api/inventory/+server';
import { load } from './+page.server';
const code = 'example-test-code-only';
const env = { INVENTORY_KIOSK_CODE: code };
function submit(action: string, supplied = code, bindings: object = env) {
	return POST({
		request: new Request('https://example.org/api/inventory?kiosk', {
			method: 'POST',
			headers: { 'x-inventory-code': supplied },
			body: new URLSearchParams({ action, id: '1', condition: 'Good', previous: 'Not assessed' })
		}),
		platform: { env: bindings },
		locals: {}
	} as unknown as Parameters<typeof POST>[0]);
}
it('never exposes the staff code and disables editing on the general kiosk', async () => {
	for (const guest of [true, false]) {
		expect(
			await load({
				url: new URL('https://example.org/kiosk/inventory' + (guest ? '?from=kiosk' : '')),
				setHeaders: vi.fn(),
				platform: { env }
			} as unknown as Parameters<typeof load>[0])
		).toEqual({ guest, editable: !guest });
	}
});
it('rejects invalid or missing credentials and all request edits', async () => {
	for (const action of ['track', 'link'])
		await expect(submit(action)).rejects.toMatchObject({ status: 403 });
	await expect(submit('details', 'wrong')).rejects.toMatchObject({ status: 403 });
	await expect(submit('condition', '', {})).rejects.toMatchObject({ status: 403 });
});
it('does not expose request data through kiosk reads', async () => {
	await expect(
		GET({
			url: new URL('https://example.org/api/inventory?kiosk&requests'),
			locals: { session: null },
			platform: { env },
			setHeaders: vi.fn()
		} as unknown as Parameters<typeof GET>[0])
	).rejects.toBeDefined();
});
it('saves an authorized item condition with the existing conflict check', async () => {
	const bind = vi.fn(() => ({ run: async () => ({ meta: { changes: 1 } }) }));
	const response = await submit('condition', code, {
		...env,
		INVENTORY_DB: { prepare: () => ({ bind: () => ({ first: async () => ({ name: 'Press' }) }) }) },
		DB: { prepare: () => ({ bind }) }
	});
	expect(await response.json()).toMatchObject({ saved: true });
	expect(bind).toHaveBeenCalledWith('1', 'Good', 'Not assessed');
});
