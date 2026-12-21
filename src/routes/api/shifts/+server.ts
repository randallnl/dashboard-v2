import { monthBounds } from '$lib/calendar/month';
import { monthlySlots, signupMonths } from '$lib/server/shifts/monthly';
import { loadMemberContext } from '$lib/server/auth/member-context';
import { ShiftRepository } from '$lib/server/db';
import { coveredByLabel } from '$lib/server/monday/shifts';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, url }) => {
	const context = await loadMemberContext({ session: locals.session, env: platform?.env });
	if (!context.capabilities.canViewShifts) {
		error(403, 'Shift access is not included with this membership.');
	}

	if (url.searchParams.has('month')) {
		const now = new Date();
		const months = signupMonths(now);
		const month = url.searchParams.get('month') || months[0];
		const bounds = monthBounds(month);
		if (!bounds || !months.includes(month))
			error(400, 'Choose this month or one of the next 12 months.');
		const stored = await new ShiftRepository(platform!.env.DB).listBetween(
			bounds.from,
			bounds.through
		);
		return json(
			{ month, months, slots: monthlySlots(month, stored, context.member.id, now) },
			{ headers: { 'cache-control': 'private, no-store' } }
		);
	}
	const from = url.searchParams.get('from') ?? new Date().toISOString().slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/u.test(from)) {
		error(400, 'The from date must use YYYY-MM-DD.');
	}

	const shifts = await new ShiftRepository(platform!.env.DB).listFromDate(from);
	return json(
		{
			available: shifts.filter((shift) => !shift.isCovered),
			covered: shifts
				.filter((shift) => shift.isCovered)
				.map((shift) => ({ ...shift, person: '', coveredBy: coveredByLabel(shift.coveredBy) })),
			syncedAt: shifts.reduce(
				(latest, shift) => (shift.syncedAt > latest ? shift.syncedAt : latest),
				''
			)
		},
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
