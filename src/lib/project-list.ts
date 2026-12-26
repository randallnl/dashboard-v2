import { isCommunityEvent } from '$lib/community-consent';
import { isCompletedProject } from './project-status';
import type { ProjectEventRecord } from './types/domain';

type Filters = {
	search: string;
	source: string;
	status: string;
	from: string;
	through: string;
	sort: string;
};

function priority(p: ProjectEventRecord) {
	switch (String(p.record.priority).trim().toLowerCase()) {
		case 'high':
			return 0;
		case 'medium':
			return 1;
		case 'low':
			return 2;
		default:
			return 3;
	}
}

export function projectList(
	projects: ProjectEventRecord[],
	filters: Filters,
	hideCompleted: boolean,
	today: string
) {
	const counts = new Map<string, number>();
	const search = filters.search.trim().toLowerCase();
	let total = 0;
	const matches = projects.filter((p) => {
		if (filters.source && filters.source !== (isCommunityEvent(p) ? 'community' : 'project')) return false;
		if (hideCompleted && isCompletedProject(p.status)) return false;
		total++;
		const status = p.status.trim();
		if (status) counts.set(status, (counts.get(status) ?? 0) + 1);
		if (filters.status && status !== filters.status) return false;
		if (filters.from && p.dateValue < filters.from) return false;
		if (filters.through && p.dateValue > filters.through) return false;
		return !search || [p.title, p.owner, p.location].join(' ').toLowerCase().includes(search);
	});
	const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	matches.sort((a, b) => {
		const date = compare(a.dateValue, b.dateValue);
		const title = compare(a.title, b.title);
		switch (filters.sort) {
			case 'title':
				return compare(a.title.toLowerCase(), b.title.toLowerCase()) || date;
			case 'status':
				return compare(a.status.toLowerCase(), b.status.toLowerCase()) || date || title;
			case 'priority':
				return priority(a) - priority(b) || date || title;
			case 'date-asc':
				return date || title;
			case 'date-desc':
				return -date || title;
			default: {
				const upcoming = a.dateValue >= today;
				const otherUpcoming = b.dateValue >= today;
				if (upcoming !== otherUpcoming) return upcoming ? -1 : 1;
				return (upcoming ? date : -date) || title;
			}
		}
	});
	const statusCounts = Array.from(counts, ([status, total]) => ({ status, total })).sort(
		(a, b) => b.total - a.total || compare(a.status.toLowerCase(), b.status.toLowerCase())
	);
	return { matches, total, statusCounts, statuses: [...counts.keys()].sort() };
}
