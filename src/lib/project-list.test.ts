import { it, expect } from 'vitest';
import { render } from 'svelte/server';
import AdminProjectsPanel from './components/AdminProjectsPanel.svelte';
import type { ProjectEventRecord } from './types/domain';
import { projectList } from './project-list';

const today = '2027-01-01';
const filters = { search: '', source: '', status: '', from: '', through: '', sort: 'upcoming' };
function project(title: string, dateValue = '', status = ''): ProjectEventRecord {
	return {
		id: title,
		title,
		dateValue,
		status,
		source: 'project',
		record: {},
		location: 'CoLab',
		owner: '',
		endDateValue: '',
		adminOnly: false,
		syncedAt: ''
	};
}

it('renders the first 24 open projects and counts before hydration', () => {
	const projects = Array.from({ length: 25 }, (_, i) =>
		project('Workshop ' + String(i).padStart(2, '0'))
	);
	projects.push(project('Finished', today, 'Completed event'));
	const { body } = render(AdminProjectsPanel, {
		props: { projects, today, readiness: new Map(), hideCompleted: true, showStatusSummary: true }
	});
	expect(body).toContain('Workshop 00');
	expect(body).toContain('Workshop 23');
	expect(body).not.toContain('Workshop 24');
	expect(body).not.toContain('Finished');
	expect(body).toContain('Page 1 of 2');
	expect(body.replace(/<[^>]+>/g, ' ')).toMatch(/Open projects\s+25\b/);
});

it('places upcoming events before past and undated work without changing the calendar order', () => {
	const projects = [
		project('No date'),
		project('Past', '2026-12-01'),
		project('Later', '2027-02-01'),
		project('Today', today)
	];
	expect(projectList(projects, filters, true, today).matches.map((p) => p.title)).toEqual([
		'Today',
		'Later',
		'Past',
		'No date'
	]);
	expect(projects[0].title).toBe('No date');
});

it('keeps status counts scoped to the source and completion toggle when searching', () => {
	const projects: ProjectEventRecord[] = [
		project('Workshop', today, ' Pending '),
		project('Other', today, 'Ongoing'),
		project('Past', today, 'NO!'),
		{ ...project('Proposal', today, 'Pending'), source: 'community' }
	];
	const options = {
		...filters,
		search: ' colab ',
		status: 'Pending',
		source: 'project',
		from: today,
		through: today
	};
	expect(projectList(projects, options, true, today)).toMatchObject({
		matches: [{ title: 'Workshop' }],
		statuses: ['Ongoing', 'Pending'],
		total: 2
	});
	expect(projectList(projects, { ...options, status: 'NO!' }, false, today).matches).toEqual([
		projects[2]
	]);
});

it('restores a filtered page with pin controls and compact metadata', () => {
	const projects = Array.from({ length: 25 }, (_, i) => ({
		...project('Studio ' + String(i).padStart(2, '0'), today, 'Ongoing'),
		record: { strategicGoal: 'Hidden strategy', priority: 'High' }
	}));
	const { body } = render(AdminProjectsPanel, {
		props: {
			projects,
			today,
			readiness: new Map(),
			view: { ...filters, status: 'Ongoing', search: 'Studio', page: 2, advanced: true },
			pins: ['project:Studio 24'],
			togglePin: () => {}
		}
	});
	expect(body).toContain('Page 2 of 2');
	expect(body).toContain('Unpin Studio 24');
	expect(body).toContain('High priority');
	expect(body).not.toContain('Studio 00');
	expect(body).not.toContain('Hidden strategy');
});
