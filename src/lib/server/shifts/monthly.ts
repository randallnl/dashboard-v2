import { datesInRange, monthBounds } from '$lib/calendar/month';
import { newYorkDate } from '$lib/public/colab-updates';
import { coveredByLabel, shiftPersonValue, shiftTime } from '$lib/server/monday/shifts';
import type { Member, Shift } from '$lib/types/domain';

const localHour = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/New_York',
	hour: '2-digit',
	hourCycle: 'h23'
});
const dateFormat = new Intl.DateTimeFormat('en-US', {
	timeZone: 'UTC',
	weekday: 'short',
	month: 'short',
	day: 'numeric'
});

export function signupMonths(now = new Date()) {
	const [year, month] = newYorkDate(now).split('-').map(Number);
	return Array.from({ length: 13 }, (_, offset) =>
		new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7)
	);
}

export function upcoming(date: string, now: Date) {
	const today = newYorkDate(now);
	return (
		date > today ||
		(date === today && Number(localHour.format(now)) < (shiftTime(date) === '2pm-4pm' ? 14 : 18))
	);
}

export function monthlySlots(month: string, stored: Shift[], memberId: string, now = new Date()) {
	const bounds = monthBounds(month);
	if (!bounds || !signupMonths(now).includes(month)) return [];
	const slots = stored
		.filter(
			(s) =>
				s.dateValue >= bounds.from &&
				s.dateValue <= bounds.through &&
				(s.isCovered || upcoming(s.dateValue, now))
		)
		.map((s) => ({
			id: s.id,
			date: s.dateValue,
			time: s.timeLabel,
			title: s.title,
			covered: s.isCovered,
			mine: s.memberId === memberId,
			canRelease: upcoming(s.dateValue, now)
		}));
	if (month >= '2027-01') {
		const taken = new Set(stored.map((s) => s.dateValue));
		for (const date of datesInRange(bounds.from, bounds.through)) {
			if (!taken.has(date) && upcoming(date, now))
				slots.push({
					id: 'optional-' + date,
					date,
					time: shiftTime(date),
					title: 'CoLab open hours',
					covered: false,
					mine: false,
					canRelease: false
				});
		}
	}
	return slots.sort((a, b) => a.date.localeCompare(b.date));
}

export async function bookOptionalShift(
	db: D1Database,
	id: string,
	member: Member,
	now = new Date()
) {
	const date = id.slice('optional-'.length);
	const slot = monthlySlots(date.slice(0, 7), [], member.id, now).find((s) => s.id === id);
	if (!slot) return false;
	// Only confirmed hours are persisted. An existing Monday shift takes precedence.
	const result = await db
		.prepare(
			`INSERT INTO colab_shifts
 (id,board_id,month,title,date_label,date_value,time_label,member_id,person,covered_by,coverage_status,is_covered,synced_at)
 SELECT ?1,'optional',?2,?3,?4,?5,?6,?7,?8,?9,'Covered',1,?10
 WHERE NOT EXISTS (SELECT 1 FROM colab_shifts WHERE date_value=?5)
 ON CONFLICT(id) DO NOTHING`
		)
		.bind(
			id,
			date.slice(0, 7),
			slot.title,
			dateFormat.format(new Date(date + 'T12:00:00Z')),
			date,
			slot.time,
			member.id,
			shiftPersonValue(member),
			coveredByLabel(member.preferredName),
			now.toISOString()
		)
		.run();
	return result.meta.changes === 1;
}

export async function changeOptionalHost(
	db: D1Database,
	shift: Shift,
	host: Member | null,
	now = new Date(),
	requestId = ''
) {
	if (shift.boardId !== 'optional' || !upcoming(shift.dateValue, now)) return false;
	const at = now.toISOString();
	const change = host
		? db
				.prepare(
					`UPDATE colab_shifts SET member_id=?3,person=?4,covered_by=?5,synced_at=?6
 WHERE id=?1 AND board_id='optional' AND member_id=?2 AND
 (?7='' OR EXISTS(SELECT 1 FROM shift_switch_requests WHERE id=?7 AND shift_id=?1 AND requester_member_id=?2 AND replacement_member_id=?3 AND status='pending'))`
				)
				.bind(
					shift.id,
					shift.memberId,
					host.id,
					shiftPersonValue(host),
					coveredByLabel(host.preferredName),
					at,
					requestId
				)
		: db
				.prepare("DELETE FROM colab_shifts WHERE id=? AND board_id='optional' AND member_id=?")
				.bind(shift.id, shift.memberId);
	const [result] = await db.batch([
		change,
		db
			.prepare(
				`UPDATE shift_switch_requests SET status=CASE WHEN id=?3 THEN 'accepted' ELSE 'cancelled' END,responded_at=?4
 WHERE shift_id=?1 AND requester_member_id=?2 AND status='pending' AND changes()=1`
			)
			.bind(shift.id, shift.memberId, requestId, at)
	]);
	return result.meta.changes === 1;
}
