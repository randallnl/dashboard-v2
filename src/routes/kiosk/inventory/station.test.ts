import { expect, it, vi } from 'vitest';
import { POST, GET } from '../../api/inventory/+server';
import { load } from './+page.server';
const code = 'example-test-code-only';
const env = { INVENTORY_KIOSK_CODE: code };
function submit(action: string, supplied = code, bindings: object = env) {
	return POST({
		request: new Request('https://example.org/api/inventory?kiosk', {
			method: 'POST',
			headers: { [action === 'unlock' ? 'x-inventory-code' : 'x-inventory-session']: supplied },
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
	const { token } = (await (await submit('unlock')).json()) as { token: string };
	for (const action of ['track', 'link'])
		await expect(submit(action, token)).rejects.toMatchObject({ status: 403 });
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
	const { token } = (await (await submit('unlock')).json()) as { token: string };
	const response = await submit('condition', token, {
		...env,
		INVENTORY_DB: { prepare: () => ({ bind: () => ({ first: async () => ({ name: 'Press' }) }) }) },
		DB: { prepare: () => ({ bind }) }
	});
	expect(await response.json()).toMatchObject({ saved: true });
	expect(bind).toHaveBeenCalledWith('1', 'Good', 'Not assessed');
});

it('allows repeated use but rejects invalid codes, rotation, tampering and expiry', async () => {
	const { validSession, lifetime } = await import('$lib/server/inventory-session');
	await expect(submit('unlock', 'wrong')).rejects.toMatchObject({ status: 403 });
	const { token } = (await (await submit('unlock')).json()) as { token: string };
	expect(await validSession(code, token)).toBe(true);
	expect(await validSession(code, token)).toBe(true);
	expect(await validSession(code + 'x', token)).toBe(false);
	expect(await validSession(code, token.replace(/\d{13}/, '9999999999999'))).toBe(false);
	const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + lifetime);
	try {
		expect(await validSession(code, token)).toBe(false);
	} finally {
		clock.mockRestore();
	}
});
