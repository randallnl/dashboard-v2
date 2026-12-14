import { afterEach, expect, it, vi } from 'vitest';
import { MondayClient } from '$lib/server/monday/client';
import { hashToken } from '$lib/server/security/tokens';
import { actions, load } from './+page.server';

afterEach(() => {
	vi.restoreAllMocks();
});
function fixture() {
	const send = vi.fn();
	const set = vi.fn();
	const writes: string[] = [];
	let saved: unknown[] = [];
	let claimed = false;
	const prepare = (sql: string) => ({
		bind: (...args: unknown[]) => ({
			run: async () => {
				writes.push(sql);
				if (sql.includes('INSERT INTO volunteer_registrations')) saved = args;
				if (sql.includes('DELETE FROM volunteer_registrations WHERE token_hash')) saved = [];
				if (sql.includes('SET claimed_at=NULL')) claimed = false;
				return { meta: { changes: 1 } };
			},
			first: async () => {
				if (sql.includes('SELECT request_count')) return { request_count: 1 };
				const claim = sql.includes('RETURNING');
				if (!saved.length || claimed || args[claim ? 1 : 0] !== saved[2]) return null;
				if (claim) claimed = true;
				return { email: saved[0], name: saved[1], task_id: saved[3] };
			}
		})
	});
	const base = {
		locals: { session: null },
		platform: {
			env: {
				DB: { prepare },
				DASHBOARD_URL: 'https://dashboard.example.org',
				EMAIL: { send },
				MONDAY_API_TOKEN: 'test'
			}
		},
		cookies: { set },
		getClientAddress: () => '127.0.0.1',
		setHeaders: vi.fn()
	};
	function event(fields: Record<string, string>) {
		return {
			...base,
			request: new Request('https://dashboard.example.org/volunteer/signup', {
				method: 'POST',
				body: new URLSearchParams(fields)
			})
		} as unknown as Parameters<typeof actions.request>[0];
	}
	const request = () =>
		actions.request(
			event({
				name: 'Jo',
				email: 'JO@example.org',
				consent: 'on',
				task: '123',
				membershipType: 'Admin'
			})
		);
	const confirm = (token: string) => actions.confirm(event({ token }));
	const link = () => new URL(send.mock.calls[0][0].text.split('\n\n')[1]);
	return { request, confirm, link, writes, send, set, base, saved: () => saved };
}

const member = {
	id: '1',
	name: 'Jo',
	column_values: [
		{ id: 'email_mkmvg87g', text: 'jo@example.org', value: null },
		{ id: 'color_mkw1xfh2', text: 'Volunteer', value: null }
	]
};
const members = (items: unknown[]) => ({ boards: [{ items_page: { cursor: null, items } }] });

it('requires a one-use verification before creating a volunteer and returning to their task', async () => {
	const monday = vi
		.spyOn(MondayClient.prototype, 'request')
		.mockResolvedValueOnce(members([]))
		.mockResolvedValueOnce({ create_item: member });
	const f = fixture();
	await f.request();
	const url = f.link();
	const token = url.searchParams.get('token')!;
	expect(url.origin).toBe('https://dashboard.example.org');
	expect(f.saved()[2]).toBe(await hashToken(token));
	expect(await load({ ...f.base, url } as unknown as Parameters<typeof load>[0])).toMatchObject({
		stage: 'confirm'
	});
	expect(monday).not.toHaveBeenCalled();
	expect(f.set).not.toHaveBeenCalled();
	await expect(f.confirm('x'.repeat(43))).resolves.toMatchObject({ status: 409 });
	await expect(f.confirm(token)).rejects.toMatchObject({
		status: 303,
		location: '/volunteer#task-123'
	});
	expect(JSON.parse(monday.mock.calls[1][1].values as string)).toMatchObject({
		color_mkw1xfh2: { label: 'Volunteer' }
	});
	expect(f.set).toHaveBeenCalledOnce();
	await expect(f.confirm(token)).resolves.toMatchObject({ status: 409 });
	expect(monday).toHaveBeenCalledTimes(2);
});
it('reuses an existing member matched by alternate email without changing the role', async () => {
	const monday = vi.spyOn(MondayClient.prototype, 'request').mockResolvedValue(
		members([
			{
				...member,
				column_values: [
					{ id: 'email_mkmvg87g', text: 'primary@example.org', value: null },
					{ id: 'text_mm358g6e', text: 'jo@example.org', value: null },
					{ id: 'color_mkw1xfh2', text: 'CoLab Member', value: null }
				]
			}
		])
	);
	const f = fixture();
	await f.request();
	await expect(f.confirm(f.link().searchParams.get('token')!)).rejects.toMatchObject({
		status: 303
	});
	expect(monday).toHaveBeenCalledOnce();
	expect(f.set).toHaveBeenCalledOnce();
});
it('does not grant access when Monday fails and allows retrying the same confirmation', async () => {
	vi.spyOn(MondayClient.prototype, 'request')
		.mockRejectedValueOnce(new Error('unavailable'))
		.mockResolvedValueOnce(members([member]));
	const f = fixture();
	await f.request();
	const token = f.link().searchParams.get('token')!;
	await expect(f.confirm(token)).resolves.toMatchObject({ status: 503 });
	expect(f.set).not.toHaveBeenCalled();
	await expect(f.confirm(token)).rejects.toMatchObject({ status: 303 });
});
