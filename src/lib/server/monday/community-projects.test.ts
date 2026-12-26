import { expect, it, vi } from 'vitest';
import { EventDirectory, mapProjectEvent, PROJECT_BOARD_ID, COMMUNITY_BOARD_ID } from './events';
import type { MondayClient } from './client';
import { communityConsentVote } from '../votes/eligibility';
import { communityConsentResolution } from '../votes/consent-resolution';
import { discordPayload } from '../discord/vote-notifier';
import { projectList } from '$lib/project-list';

const now = '2027-03-01T10:00:00.000Z';
const proposal = {
	id: '123',
	name: 'Open studio',
	group: { title: 'Community Led Event' },
	column_values: [
		{ id: 'person', text: 'Internal manager', value: null },
		{ id: 'text_mmad2wz9', text: 'Alex Rivera', value: null },
		{ id: 'text_mmadpb9g', text: 'alex@example.org', value: null },
		{ id: 'long_textcpoc5a4u', text: 'Private planning note', value: null },
		{ id: 'text_mm2vbpn3', text: 'Print and share art', value: null },
		{ id: 'date_mkns6cak', text: '', value: '{"date":"2027-03-12","time":"23:00:00"}' }
	]
};
const internal = {
	...proposal,
	id: '124',
	group: { title: 'Internal' },
	column_values: [...proposal.column_values, { id: 'status', text: 'Pending', value: null }]
};

it('reads both groups from the project board, including subsequent pages, without duplicate records', async () => {
	const request = vi
		.fn()
		.mockResolvedValueOnce({ boards: [{ items_page: { items: [internal], cursor: 'next' } }] })
		.mockResolvedValueOnce({ next_items_page: { items: [proposal], cursor: null } });
	const directory = new EventDirectory({ request } as unknown as MondayClient);
	const projects = await directory.list();
	expect(request).toHaveBeenCalledTimes(2);
	expect(request.mock.calls[0][1].boardId).toBe(PROJECT_BOARD_ID);
	for (const [query, args] of request.mock.calls) {
		expect(query).toContain('group { title }');
		expect(args.columnIds).toEqual(
			expect.arrayContaining(['text_mmad2wz9', 'text_mmadpb9g', 'long_textcpoc5a4u'])
		);
	}
	expect(projects).toHaveLength(2);
	expect(communityConsentVote(projects[0])).toBeNull();
	expect(projects[1]).toMatchObject({
		source: 'project',
		owner: 'Internal manager',
		adminOnly: false,
		status: 'Pending',
		record: {
			communityLed: true,
			organizerName: 'Alex Rivera',
			organizerEmail: 'alex@example.org',
			additionalDetails: 'Private planning note'
		}
	});
	const filters = {
		source: 'community',
		search: '',
		status: '',
		from: '',
		through: '',
		sort: 'title'
	};
	expect(projectList(projects, filters, false, '2027-01-01').matches).toEqual([projects[1]]);
	expect(
		projectList(projects, { ...filters, source: 'project' }, false, '2027-01-01').matches
	).toEqual([projects[0]]);
});

it('opens a single community vote linking to the full project and waits for delivery', () => {
	const project = mapProjectEvent(proposal, now);
	const motion = communityConsentVote(project)!;
	expect(motion).toMatchObject({
		id: 'community:123',
		submittedBy: 'Alex Rivera',
		titleUrl: '/items/project/123',
		deadline: ''
	});
	const embed = discordPayload(motion, 'https://example.org').embeds[0];
	expect(embed.fields).toContainEqual({ name: 'Submitted by', value: 'Alex Rivera', inline: true });
	expect(JSON.stringify(embed)).not.toMatch(
		/alex@example.org|Private planning note|Internal manager/
	);
	expect(communityConsentResolution(project, [], new Date('2027-04-01'))).toBe('active');
	const sent = { ...project, consentStartedAt: now };
	expect(communityConsentResolution(sent, [], new Date('2027-03-03T09:59Z'))).toBe('active');
	expect(communityConsentResolution(sent, [], new Date('2027-03-03T10:00Z'))).toBe('approve');
	expect(communityConsentVote({ ...sent, status: 'Approved' })).toBeNull();
});

it.each([
	['project', PROJECT_BOARD_ID, 'status'],
	['community', COMMUNITY_BOARD_ID, 'status_mkmxzk3x']
] as const)('writes Approved to the originating %s board', async (source, boardId, column) => {
	const request = vi.fn().mockResolvedValue({ change_multiple_column_values: { id: '123' } });
	await new EventDirectory({ request } as unknown as MondayClient).approveCommunityEvent(
		'123',
		source
	);
	expect(request.mock.calls[0][1]).toMatchObject({
		boardId,
		itemId: '123',
		columnValues: JSON.stringify({ [column]: { label: 'Approved' } })
	});
});

it('rechecks the Monday group and status before auto-approval', async () => {
	const current = {
		...proposal,
		state: 'active',
		board: { id: PROJECT_BOARD_ID },
		column_values: [{ id: 'status', text: '' }]
	};
	const request = vi
		.fn()
		.mockResolvedValueOnce({ items: [current] })
		.mockResolvedValueOnce({ items: [{ ...current, group: { title: 'Internal' } }] })
		.mockResolvedValueOnce({
			items: [{ ...current, column_values: [{ id: 'status', text: 'Rejected' }] }]
		})
		.mockResolvedValueOnce({ items: [] });
	const directory = new EventDirectory({ request } as unknown as MondayClient);
	expect(await directory.isPendingProposal('123', 'project')).toBe(true);
	for (let index = 0; index < 3; index++)
		expect(await directory.isPendingProposal('123', 'project')).toBe(false);
});

it('queues the live plural form group and uses the selected space only for community events', () => {
	const location = { id: 'dropdown_mknqezw8', text: 'CoLab', value: null };
	const form = {
		...proposal,
		group: { title: 'Community Led Events' },
		column_values: [...proposal.column_values, location]
	};
	const event = mapProjectEvent(form, now);
	expect(communityConsentVote(event)).toMatchObject({
		id: 'community:123',
		eventLocation: 'CoLab',
		deadline: ''
	});
	expect(
		mapProjectEvent(
			{ ...form, column_values: [location, { id: 'text_mm17ts1g', text: 'Studio', value: null }] },
			now
		).location
	).toBe('Studio');
	const other = mapProjectEvent({ ...form, group: { title: 'Community Led Events Archive' } }, now);
	expect(other.location).toBe('');
	expect(communityConsentVote(other)).toBeNull();
});
