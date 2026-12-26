import { mapCommunityEvent } from '$lib/server/monday/events';
import { communityConsentVote } from '$lib/server/votes/eligibility';
import type { Vote } from '$lib/types/domain';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discordPayload, postVoteToDiscord, recentVote } from './vote-notifier';

const vote: Vote = {
	id: 'equipment:request-1',
	type: 'Consent Vote',
	question: 'Material/equipment request: Button maker',
	details: 'Requested by: Alex\nEstimated cost: $125',
	submittedAt: '2026-08-04',
	deadline: '2026-09-21',
	linkUrl: 'https://example.com/button-maker',
	linkLabel: 'View requested item'
};

afterEach(() => vi.unstubAllGlobals());

describe('Discord vote notifications', () => {
	it.each([
		['00:30:00', 'Event date and time', 'Saturday, January 2, 2027 · 7:30 PM EST'],
		[null, 'Event date', 'Sunday, January 3, 2027']
	])(
		'shows the proposed schedule separately from the deadline for Monday time %s',
		(time, name, value) => {
			const proposal = mapCommunityEvent(
				{
					id: '123',
					name: 'Print night',
					column_values: [
						{ id: 'date_Mjj7b71V', text: '', value: JSON.stringify({ date: '2027-01-03', time }) }
					]
				},
				'2026-12-01T12:00:00Z'
			);
			const motion = communityConsentVote(proposal)!;
			const fields = discordPayload(motion, 'https://dashboard.example').embeds[0].fields;
			expect(fields[0]).toEqual({ name, value, inline: false });
			expect(fields).toContainEqual({ name: 'Respond by', value: motion.deadline, inline: true });
			expect(
				discordPayload({ ...motion, deadline: '' }, 'https://dashboard.example').embeds[0].fields[0]
			).toEqual(fields[0]);
		}
	);

	it('includes the organizer and requested space even without a schedule, excluding private fields', () => {
		const proposal = mapCommunityEvent(
			{
				id: '123',
				name: 'Print night',
				column_values: [
					{ id: 'short_text_Mjj7ibQU', text: 'Alex Rivera', value: null },
					{ id: 'multi_selectgtgkuzvw', text: 'Community Room', value: null },
					{ id: 'email_mkp6jep', text: 'alex@example.org', value: null },
					{ id: 'long_text_1_Mjj7QGiT', text: 'Private notes', value: null }
				]
			},
			'2026-12-01T12:00:00Z'
		);
		const motion = communityConsentVote(proposal)!;
		const payload = discordPayload(motion, 'https://dashboard.example');
		expect(payload.embeds[0].fields.slice(0, 2)).toEqual([
			{ name: 'Submitted by', value: 'Alex Rivera', inline: true },
			{ name: 'Requested space', value: 'Community Room', inline: true }
		]);
		expect(JSON.stringify(payload)).not.toMatch(/alex@example.org|Private notes/);
	});

	it.each(['', 'alex@example.org', 'Alex (603) 555-0123'])(
		'omits missing or sensitive organizer values (%s)',
		(submittedBy) => {
			const motion = { ...vote, id: 'community:1', submittedBy };
			const fields = discordPayload(motion, 'https://dashboard.example').embeds[0].fields;
			expect(fields.some((f) => f.name === 'Submitted by')).toBe(false);
		}
	);

	it('omits the schedule for unrelated motions and missing event dates', () => {
		for (const motion of [
			{ ...vote, submittedBy: 'Alex', eventLocation: 'Studio' },
			{ ...vote, id: 'community:1', eventDate: '' }
		]) {
			expect(
				discordPayload(motion, 'https://dashboard.example').embeds[0].fields.map((f) => f.name)
			).toEqual(['Vote type', 'Respond by']);
		}
	});

	it('builds a mention-safe embed with dashboard and related-item links', () => {
		const payload = discordPayload(vote, 'https://dashboard.queerlective.com/');

		expect(payload.allowed_mentions).toEqual({ parse: [] });
		expect(payload.embeds[0]).toMatchObject({
			title: vote.question,
			url: 'https://dashboard.queerlective.com/?view=colab&tab=resources&motion=equipment%3Arequest-1#votes'
		});
		expect(payload.embeds[0].description).toContain(
			'[View requested item](https://example.com/button-maker)'
		);
	});

	it('only selects motions submitted near the scheduled run', () => {
		const now = new Date('2026-08-04T17:00:00Z');
		expect(recentVote(vote, now)).toBe(true);
		expect(recentVote({ ...vote, submittedAt: '2026-07-20' }, now)).toBe(false);
		expect(recentVote({ ...vote, submittedAt: '2026-08-05' }, now)).toBe(false);
		expect(recentVote({ ...vote, submittedAt: '' }, now)).toBe(false);
	});

	it('posts JSON without reading or logging the webhook response body', async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
		vi.stubGlobal('fetch', fetchMock);

		await postVoteToDiscord('https://discord.example/webhook', vote, 'https://dashboard.example');

		expect(fetchMock).toHaveBeenCalledWith(
			'https://discord.example/webhook',
			expect.objectContaining({ method: 'POST' })
		);
	});

	it('surfaces Discord delivery failures for D1 retry handling', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 429 })));

		await expect(
			postVoteToDiscord('https://discord.example/webhook', vote, 'https://dashboard.example')
		).rejects.toThrow('HTTP 429');
	});
});
