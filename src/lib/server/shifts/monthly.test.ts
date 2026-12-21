import { describe, it, expect, vi } from 'vitest';
import { signupMonths, monthlySlots, bookOptionalShift, upcoming } from './monthly';
import type { Member, Shift } from '$lib/types/domain';

const now = new Date('2026-12-15T12:00:00Z');
describe('monthly CoLab sign-ups', () => {
	it('offers all of 2027 from December with the same Sunday and weekday hours', () => {
		const months = signupMonths(now);
		expect(months[0]).toBe('2026-12');
		expect(months.at(-1)).toBe('2027-12');
		const slots = months.flatMap((month) => monthlySlots(month, [], 'me', now));
		expect(slots).toHaveLength(365);
		expect(slots.filter((s) => s.time === '2pm-4pm')).toHaveLength(52);
		expect(slots.slice(0, 4).map((s) => s.time)).toEqual([
			'6pm-8pm',
			'6pm-8pm',
			'2pm-4pm',
			'6pm-8pm'
		]);
		expect(monthlySlots('2028-01', [], 'me', now)).toEqual([]);
	});
	it('uses local start times across the year boundary and daylight saving time', () => {
		expect(signupMonths(new Date('2027-01-01T03:00Z'))[0]).toBe('2026-12');
		expect(upcoming('2027-01-03', new Date('2027-01-03T18:59Z'))).toBe(true);
		expect(upcoming('2027-01-03', new Date('2027-01-03T19:00Z'))).toBe(false);
		expect(upcoming('2027-07-05', new Date('2027-07-05T22:00Z'))).toBe(false);
	});
	it('uses existing shifts instead of offering duplicates and hides the host identity', () => {
		const existing = [
			{ id: '11', dateValue: '2027-02-03', isCovered: true, memberId: 'me', person: 'Jo' },
			{ id: '12', dateValue: '2027-02-04', isCovered: false }
		] as Shift[];
		const slots = monthlySlots('2027-02', existing, 'me', now);
		expect(slots).toHaveLength(28);
		expect(slots[2]).toMatchObject({ id: '11', covered: true, mine: true });
		expect(slots[2]).not.toHaveProperty('person');
		expect(slots[3].id).toBe('12');
		expect(monthlySlots('2027-02', existing, 'other', now)[2].mine).toBe(false);
	});
	it('rejects invented, past and out-of-range slots before writing', async () => {
		const prepare = vi.fn();
		for (const id of [
			'optional-2027-02-29',
			'optional-2027-01-01',
			'optional-2028-11-05',
			'optional-2027-01-04-extra'
		]) {
			expect(
				await bookOptionalShift(
					{ prepare } as unknown as D1Database,
					id,
					{} as Member,
					new Date('2027-01-02T12:00Z')
				)
			).toBe(false);
		}
		expect(prepare).not.toHaveBeenCalled();
	});
});
