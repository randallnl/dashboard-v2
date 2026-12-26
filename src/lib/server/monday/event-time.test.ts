import { it, expect, vi } from 'vitest';
import { eventTimeInput, withEventTime } from '$lib/event-time';
import { eventDate, moveEventTime, mondayDate } from './event-time';
import { mapCommunityEvent, mapProjectEvent, EventDirectory } from './events';
import type { MondayClient } from './client';

const column = (id: string, time: string | null) => ({
	id,
	text: '',
	value: JSON.stringify({ date: '2027-01-03', time })
});

it('shows the local evening on both Monday boards and preserves project end times', () => {
	const item = {
		id: '1',
		name: 'Studio',
		column_values: [
			column('date_mkns6cak', '00:00:00'),
			column('date_mm171v9p', '02:30:00'),
			column('date_Mjj7b71V', '00:00:00')
		]
	};
	const project = mapProjectEvent(item, '');
	const community = mapCommunityEvent(item, '');
	for (const event of [project, community]) {
		expect(event.dateValue).toBe('2027-01-02');
		expect(withEventTime('Jan 2', event.record.startAt)).toBe('Jan 2 · 7:00 PM EST');
	}
	expect(project.endDateValue).toBe('2027-01-02');
	expect(withEventTime('Jan 2', project.record.endAt)).toBe('Jan 2 · 9:30 PM EST');
});

it('leaves date-only events alone and handles invalid times', () => {
	for (const value of [column('date', null).value, 'invalid', column('date', '25:61:00').value]) {
		const event = eventDate(value, '2027-01-03');
		expect(event.day).toBe('2027-01-03');
		expect(withEventTime('Jan 3', event.at)).toBe('Jan 3');
	}
});

it('keeps local times when rescheduling and detects missing spring-forward times', () => {
	const at = moveEventTime('2027-07-02', '2027-01-03T00:00:00.000Z');
	expect(withEventTime('Jul 2', at)).toBe('Jul 2 · 7:00 PM EDT');
	expect(mondayDate('2027-07-02', at!)).toEqual({ date: '2027-07-02', time: '23:00:00' });
	expect(moveEventTime('2027-03-14', '2027-01-03T07:30:00.000Z')).toBeNull();
});

it('does not rewrite unchanged Monday dates during unrelated edits', async () => {
	const request = vi.fn().mockResolvedValue({});
	const directory = new EventDirectory({ request } as unknown as MondayClient);
	const dates = { dateValue: '2027-01-02', endDateValue: '2027-01-03' };
	await directory.update(
		'project',
		'1',
		{
			...dates,
			title: 'Studio',
			status: 'Done',
			description: '',
			registrationUrl: '',
			location: ''
		},
		dates
	);
	const values = JSON.parse(request.mock.calls[0][1].columnValues);
	expect(values).not.toHaveProperty('date_mkns6cak');
	expect(values).not.toHaveProperty('date_mm171v9p');
});

it('prefills local times and distinguishes omitted, cleared, invalid and midnight values', () => {
	const previous = '2027-01-03T00:30:00.000Z';
	expect(eventTimeInput(previous)).toBe('19:30');
	expect(eventTimeInput('')).toBe('');
	expect(moveEventTime('2027-01-02', previous)).toBe(previous);
	expect(moveEventTime('2027-01-02', previous, '')).toBe('');
	expect(moveEventTime('2027-01-02', previous, '00:00')).toBe('2027-01-02T05:00:00.000Z');
	expect(moveEventTime('2027-03-14', '', '02:30')).toBeNull();
	expect(moveEventTime('', '', '12:00')).toBeNull();
	expect(moveEventTime('2027-01-02', previous, '27:00')).toBeNull();
	expect(moveEventTime('2027-11-07', '2027-11-07T06:30:00.000Z', '01:30')).toBe(
		'2027-11-07T06:30:00.000Z'
	);
});

it.each(['project', 'community'] as const)(
	'writes time-only edits to the %s date column and can clear time without removing the date',
	async (source) => {
		const request = vi.fn().mockResolvedValue({});
		const directory = new EventDirectory({ request } as unknown as MondayClient);
		const dates = {
			dateValue: '2027-07-02',
			endDateValue: source === 'project' ? '2027-07-02' : ''
		};
		const key = source === 'project' ? 'date_mkns6cak' : 'date_Mjj7b71V';
		const update = {
			...dates,
			title: 'Studio',
			status: 'Pending',
			description: '',
			registrationUrl: '',
			location: '',
			startAt: moveEventTime(dates.dateValue, '', '20:15')!,
			endAt: source === 'project' ? moveEventTime(dates.endDateValue, '', '22:30')! : ''
		};
		await directory.update(source, '1', update, dates);
		const values = JSON.parse(request.mock.calls[0][1].columnValues);
		expect(values[key]).toEqual({ date: '2027-07-03', time: '00:15:00' });
		if (source === 'project')
			expect(values.date_mm171v9p).toEqual({ date: '2027-07-03', time: '02:30:00' });
		else expect(values).not.toHaveProperty('date_mm171v9p');
		await directory.update(
			source,
			'1',
			{ ...update, startAt: '' },
			{ ...dates, record: { startAt: update.startAt, endAt: update.endAt } }
		);
		const cleared = JSON.parse(request.mock.calls[1][1].columnValues);
		expect(cleared[key]).toEqual({ date: '2027-07-02' });
		expect(cleared).not.toHaveProperty('date_mm171v9p');
	}
);
