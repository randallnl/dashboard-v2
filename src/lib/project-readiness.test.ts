import { attentionItems, shortcuts } from './project-workspace';
import { expect, it } from 'vitest';
import { readiness, type ProjectFacts } from './project-readiness';
import type { ProjectEventRecord } from './types/domain';

const p: ProjectEventRecord = {
	id: '42',
	title: 'Screen printing',
	source: 'project',
	status: 'Working on it',
	owner: '',
	adminOnly: true,
	location: 'CoLab',
	dateValue: '2027-02-01',
	endDateValue: '',
	syncedAt: '2027-01-02',
	record: {}
};
const f: ProjectFacts = {
	key: 'project:42',
	listed: 0,
	hosted: 0,
	archived: 0,
	objected: 0,
	social: null,
	socialId: null,
	shopify: null,
	article: null,
	upcoming: null,
	guild: null,
	discord: null,
	announcement: null,
	skipped: null,
	changed: null
};
function run(record: Partial<ProjectEventRecord> = {}, facts: Partial<ProjectFacts> = {}) {
	return readiness(
		{ ...p, ...record },
		{ ...f, ...facts },
		'2027-01-02',
		'store',
		Date.parse('2027-01-02')
	);
}
it('identifies missing event materials and hosts within 30 days', () => {
	expect(run().alerts.map((a) => a.group)).toEqual(['Missing public details', 'Host needed']);
	expect(run({ dateValue: '2027-02-02' }).alerts).toEqual([]);
	expect(run({ status: 'NO!' }).alerts).toEqual([]);
	expect(run({}, { skipped: 'poster,registration,host' }).alerts).toEqual([]);
});
it('counts only required checks and points to the existing social post', () => {
	const row = run(
		{ record: { description: 'Demo', selectedPosterFileId: '1' } },
		{
			hosted: 1,
			listed: 1,
			shopify: 'https://example.org',
			discord: '123',
			social: 'scheduled',
			socialId: 'post#1',
			skipped: 'registration'
		}
	);
	expect(row).toMatchObject({
		percent: 100,
		total: 8,
		complete: 8,
		social: '/social?post=post%231',
		alerts: []
	});
	expect(run({}, { social: 'draft', guild: '1' }).complete).toBe(1);
});
it('uses end date plus two days even when a project is complete', () => {
	const record = { dateValue: '2026-12-12', status: 'Completed event' };
	const facts = { listed: 1, upcoming: 1, article: 'gid://shopify/Article/123' };
	expect(run({ ...record, endDateValue: '2027-01-01' }, facts).alerts).toHaveLength(0);
	const alerts = run({ ...record, endDateValue: '2026-12-31' }, facts).alerts;
	expect(alerts).toHaveLength(2);
	expect(alerts[1].href).toContain('/store/store/content/articles/123');
});
it('uses real activity and ignores completed tasks and future deadlines', () => {
	const row = run(
		{
			dateValue: '',
			record: {
				tasks: [
					{ title: 'A', dueDate: '2027-01-01' },
					{ title: 'B', dueDate: '2027-01-02' },
					{ title: 'C', dueDate: '2026-12-01', completed: true }
				]
			}
		},
		{ changed: '2026-12-03' }
	);
	expect(row.alerts.map((a) => a.group)).toEqual(['Overdue tasks', 'Quiet for 30+ days']);
	expect(row.alerts[0].detail).toBe('A · due 2027-01-01');
});
it('keeps archived community proposals out of the rail and separates consent from publishing', () => {
	const record = { source: 'community' as const, status: 'Pending', consentStartedAt: '' };
	expect(run(record, { archived: 1 })).toMatchObject({ event: false, alerts: [] });
	expect(run(record, { objected: 1 }).alerts[0]).toMatchObject({
		group: 'Consent objections',
		href: expect.stringContaining('community%3A42')
	});
	expect(run({ ...record, status: 'Approved' }).alerts).toEqual([]);
});

it('ranks urgent actions before routine checks and links submissions to their group', () => {
	const row = run({
		record: { tasks: [{ title: 'Setup', dueDate: '2026-12-31', completed: false }] }
	});
	const items = attentionItems(
		[row],
		[
			{ projectId: '42', count: 3, group: 'Test & Review' },
			{ projectId: 'other', count: 1, group: 'Other' }
		]
	);
	expect(items.map((i) => i.action)).toEqual([
		'Review tasks',
		'Assign host',
		'Update details',
		'Review submissions'
	]);
	expect(items[0].href).toContain('#workspace-schedule');
	expect(items[3].href).toBe('/projects?tab=submissions&group=Test%20%26%20Review');
});

it('shows only available shortcuts and keeps project and community IDs distinct', () => {
	const community = { ...p, source: 'community' as const };
	expect(shortcuts(['community:42', 'project:hidden', 'project:42'], [p, community])).toEqual([
		community,
		p
	]);
});
