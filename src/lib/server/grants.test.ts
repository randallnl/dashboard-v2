import { describe, expect, it, vi } from 'vitest';
import { saveGrant, loadGrants } from './grants';
import { due, grantLink, inProgress, type Grant, type Outreach } from '$lib/grants';
import { loadMemberContext, type MemberContext } from './auth/member-context';

vi.mock('./auth/member-context', async (original) => ({
	...(await original<typeof import('./auth/member-context')>()),
	loadMemberContext: vi.fn()
}));
function run(fields: Record<string, string>, admin = true, as = false) {
	vi.mocked(loadMemberContext).mockResolvedValueOnce({
		viewerCapabilities: { isAdmin: admin },
		isViewingAs: as,
		viewer: { preferredName: 'Jo' }
	} as MemberContext);
	const bind = vi.fn((...args: unknown[]) => ({
		run: async () => ({ meta: { changes: args.length ? 1 : 0 } })
	}));
	const prepare = vi.fn(() => ({ bind }));
	const request = new Request('https://example.org/operations', {
		method: 'POST',
		body: new URLSearchParams(fields)
	});
	const result = saveGrant({
		request,
		locals: {},
		platform: { env: { DB: { prepare } } }
	} as unknown as Parameters<typeof saveGrant>[0]);
	return { result, bind, prepare };
}
describe('grant tracking', () => {
	it.each([
		[false, false],
		[true, true]
	])('restricts writes to admins in their own view', async (admin, as) => {
		const { result, prepare } = run({ intent: 'complete' }, admin, as);
		await expect(result).rejects.toMatchObject({ status: 403 });
		expect(prepare).not.toHaveBeenCalled();
	});
	it('keeps missing amounts distinct from zero and stores cents', async () => {
		const { result, bind } = run({
			intent: 'grant',
			name: 'Arts',
			status: 'Eligible',
			requested: '50.05',
			potential: '0'
		});
		await result;
		expect(JSON.parse(String(bind.mock.calls[0][0]))).toMatchObject({
			received: null,
			requested: 5005,
			potential: 0
		});
	});
	it('rejects invalid dates, amounts and outreach without a contact', async () => {
		for (const fields of [
			{ intent: 'grant', name: 'A', status: 'Submitted', deadline: '2027-02-29' },
			{ intent: 'grant', name: 'A', status: 'Eligible', requested: '-1' },
			{ intent: 'contact', channel: 'Email', contacted_on: '2025-01-01', contact: '' }
		] as Record<string, string>[]) {
			const { result, prepare } = run(fields);
			await expect(result).resolves.toMatchObject({ status: 400 });
			expect(prepare).not.toHaveBeenCalled();
		}
	});
	it('records the actual actor and associates an interaction only with the correct grant', async () => {
		const { result, bind } = run({
			intent: 'contact',
			id: 'a',
			contact: 'Alex',
			channel: 'Phone',
			contacted_on: '2025-02-01',
			recorded_by: 'Other'
		});
		await result;
		expect(bind.mock.calls[0].slice(1)).toEqual([
			'a',
			'Alex',
			'',
			'2025-02-01',
			'Phone',
			'',
			'',
			'Jo'
		]);
		const db = {
			prepare: (sql: string) => ({
				all: async () => ({
					results: sql.includes('grant_outreach')
						? [{ grant_id: 'a', contact: 'Alex' }]
						: [
								{ id: 'a', details: '{}' },
								{ id: 'b', details: '{}' }
							]
				})
			})
		} as unknown as D1Database;
		expect((await loadGrants(db)).map((g) => g.history.length)).toEqual([1, 0]);
	});
	it('excludes completed follow-ups and past grants from current work', () => {
		expect(due({ follow_up: '2026-01-01', completed: 0 } as Outreach, '2026-01-01')).toBe(true);
		expect(due({ follow_up: '2026-01-01', completed: 1 } as Outreach, '2026-01-02')).toBe(false);
		expect(inProgress({ archived: true, status: 'Eligible' } as Grant)).toBe(false);
		expect(grantLink('nhcf.org')).toBe('https://nhcf.org/');
		expect(grantLink('javascript:alert(1)')).toBe('');
	});
});
