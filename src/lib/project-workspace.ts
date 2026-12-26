import type { Alert, Readiness, ReviewCount } from './project-readiness';
import { projectKey } from './project-readiness';
import type { ProjectEventRecord } from './types/domain';

export function initialList() {
	return {
		search: '',
		source: '',
		status: '',
		from: '',
		through: '',
		sort: 'upcoming',
		page: 1,
		advanced: false
	};
}
export type ListState = ReturnType<typeof initialList>;

const actions: Record<string, string> = {
	'Consent objections': 'Review objection',
	'Overdue tasks': 'Review tasks',
	'Host needed': 'Assign host',
	'Missing public details': 'Update details',
	'Unreviewed submissions': 'Review submissions',
	'Pending consent': 'Review proposal',
	'Past event cleanup': 'Update listing',
	'Quiet for 30+ days': 'Check activity'
};
const order = Object.keys(actions);
export function attentionItems(rows: Readiness[], reviews: ReviewCount[]) {
	const projects = new Map(
		rows.filter((r) => r.active && r.p.source === 'project').map((r) => [r.p.id, r])
	);
	const items = rows.flatMap((row) =>
		row.alerts.map((alert) => ({ ...alert, key: projectKey(row.p) }))
	);
	for (const review of reviews) {
		const row = projects.get(review.projectId);
		if (!row || !review.count) continue;
		items.push({
			key: projectKey(row.p),
			group: 'Unreviewed submissions',
			title: row.p.title,
			detail: review.count + ' awaiting review',
			date: row.p.dateValue,
			href: '/projects?tab=submissions&group=' + encodeURIComponent(review.group)
		});
	}
	return items
		.sort(
			(a, b) =>
				order.indexOf(a.group) - order.indexOf(b.group) ||
				(a.date || 'z').localeCompare(b.date || 'z')
		)
		.map((item) => ({ ...item, action: actions[item.group] }));
}
export type AttentionItem = ReturnType<typeof attentionItems>[number];
const shortDate = new Intl.DateTimeFormat('en-US', {
	month: 'short',
	day: 'numeric',
	year: 'numeric',
	timeZone: 'UTC'
});
export function projectDay(value: string) {
	const date = new Date(value + 'T00:00:00Z');
	return Number.isFinite(date.getTime()) ? shortDate.format(date) : value;
}
export function alertLabel(item: Alert) {
	if (item.group === 'Consent objections') return 'Approval paused';
	if (item.group === 'Pending consent')
		return item.detail === 'Review pending event' ? 'Review period ended' : 'Awaiting consent';
	if (item.group === 'Host needed') return 'Host needed · ' + projectDay(item.date);
	if (item.group === 'Missing public details') return 'Missing: ' + item.detail;
	if (item.group === 'Overdue tasks')
		return 'Overdue · ' + item.detail.replace('due ' + item.date, 'due ' + projectDay(item.date));
	return item.detail;
}
export function shortcuts(keys: string[], projects: ProjectEventRecord[]) {
	const byKey = new Map(projects.map((p) => [projectKey(p), p]));
	return keys.flatMap((key) => byKey.get(key) ?? []);
}
export function readKeys(member: string, kind: 'recent' | 'pins') {
	try {
		const value: unknown = JSON.parse(
			localStorage.getItem('projects:' + member + ':' + kind) ?? '[]'
		);
		if (Array.isArray(value))
			return [...new Set(value.filter((v): v is string => typeof v === 'string'))];
	} catch {
		/* Storage can be disabled on shared devices. */
	}
	return [];
}
export function saveKeys(member: string, kind: 'recent' | 'pins', keys: string[]) {
	try {
		localStorage.setItem('projects:' + member + ':' + kind, JSON.stringify(keys));
		return true;
	} catch {
		return false;
	}
}
export function rememberProject(member: string, key: string) {
	saveKeys(
		member,
		'recent',
		[key, ...readKeys(member, 'recent').filter((id) => id !== key)].slice(0, 5)
	);
}
