import type { ProjectEventRecord, ProjectTask } from '$lib/types/domain';
import { isCompletedProject } from '$lib/project-status';
import { isCommunityEvent, votePath } from '$lib/community-consent';

export const requirements = {
	when: 'Date and location',
	description: 'Event description',
	poster: 'Public poster',
	registration: 'Registration link',
	host: 'Assigned host',
	links: 'Queerlective Links',
	shopify: 'Shopify event',
	discord: 'Discord event',
	social: 'Social scheduled or published'
};
export type Requirement = keyof typeof requirements;
export type ProjectFacts = {
	key: string;
	changed: string | null;
	hosted: number;
	listed: number;
	shopify: string | null;
	article: string | null;
	upcoming: number | null;
	discord: string | null;
	guild: string | null;
	announcement: string | null;
	social: string | null;
	socialId: string | null;
	skipped: string | null;
	archived: number;
	objected: number;
};
export type Alert = { group: string; title: string; detail: string; href: string; date: string };
export type ReviewCount = { projectId: string; group: string; count: number };
export function projectKey(p: ProjectEventRecord) {
	return p.source + ':' + p.id;
}
function days(a: string, b: string) {
	return (Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86400000;
}
export function readiness(
	p: ProjectEventRecord,
	f: ProjectFacts,
	today: string,
	store: string,
	now = Date.now()
) {
	const href = '/items/' + p.source + '/' + encodeURIComponent(p.id);
	const project = p.source === 'project';
	const active = !isCompletedProject(p.status);
	const end = p.endDateValue || p.dateValue;
	const past = !!end && end < today;
	const alerts: Alert[] = [];
	const text = (key: string) => (typeof p.record[key] === 'string' ? p.record[key].trim() : '');
	const alert = (group: string, detail: string, url = href, date = p.dateValue) =>
		alerts.push({ group, title: p.title, detail, href: url, date });
	const publicDetails = href + '#public-link-reference-title';
	const social = f.socialId
		? '/social?post=' + encodeURIComponent(f.socialId)
		: '/social?source=' + p.source + '&id=' + encodeURIComponent(p.id);
	const done = {
		when: !!(p.dateValue && p.location.trim()),
		description: p.record.hasDescription === true || !!text('description'),
		poster: !!(text('posterUrl') || text('selectedPosterFileId')),
		registration: !!text('registrationUrl'),
		host: !!f.hosted,
		links: !!f.listed,
		shopify: !!f.shopify,
		discord: !!f.discord,
		social: ['scheduled', 'published'].includes(f.social || '')
	};
	const skipped = new Set((f.skipped || '').split(','));
	const checks = (Object.keys(requirements) as Requirement[]).map((key) => ({
		key,
		label: requirements[key],
		done: done[key],
		skip: skipped.has(key),
		href:
			key === 'host'
				? href + '#workspace-people'
				: key === 'discord'
					? href + '#discord-publish'
					: key === 'social'
						? social
						: key === 'when'
							? href + '#workspace-overview'
							: publicDetails
	}));
	const required = checks.filter((c) => !c.skip);
	const complete = required.filter((c) => c.done).length;
	const percent = required.length ? Math.round((100 * complete) / required.length) : null;
	const event =
		project &&
		!!(
			p.dateValue ||
			/event|market|workshop|festival/i.test(text('category')) ||
			done.shopify ||
			done.links ||
			done.registration ||
			done.discord ||
			f.social
		);
	if (active && project) {
		const tasks: ProjectTask[] = Array.isArray(p.record.tasks) ? p.record.tasks : [];
		const overdue = tasks
			.filter((t) => !t.completed && t.dueDate && t.dueDate < today)
			.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
		if (overdue.length)
			alert(
				'Overdue tasks',
				overdue[0].title +
					' · due ' +
					overdue[0].dueDate +
					(overdue.length > 1 ? ' +' + (overdue.length - 1) : ''),
				href + '#workspace-schedule',
				overdue[0].dueDate
			);
		if (!past && p.dateValue && days(p.dateValue, today) <= 30) {
			const missing = required.filter((c) => !c.done && ['poster', 'registration'].includes(c.key));
			if (missing.length)
				alert('Missing public details', missing.map((c) => c.label).join(' · '), publicDetails);
			if (!done.host && !skipped.has('host'))
				alert('Host needed', p.dateValue, href + '#workspace-people');
		}
		const last = f.changed || text('creationLog');
		if (!past && last && days(today, last) >= 30)
			alert(
				'Quiet for 30+ days',
				'Last activity ' + last.slice(0, 10),
				href + '#workspace-activity',
				last
			);
	}
	if (isCommunityEvent(p) && p.status.trim().toLowerCase() === 'pending' && !f.archived) {
		const expired =
			Date.parse(p.consentStartedAt || text('creationLog')) + 48 * 3600000 <= now &&
			p.consentStartedAt !== '';
		alert(
			f.objected ? 'Consent objections' : 'Pending consent',
			f.objected ? 'Review objection' : expired ? 'Review pending event' : 'Review proposal',
			expired ? href : votePath('community:' + p.id)
		);
	}
	const article = f.article?.match(/^gid:\/\/shopify\/Article\/(\d+)$/)?.[1];
	const adminArticle = article
		? 'https://admin.shopify.com/store/' +
			encodeURIComponent(store) +
			'/content/articles/' +
			article
		: '';
	if (project && days(today, end) >= 2) {
		if (done.links) alert('Past event cleanup', 'Remove from Links', publicDetails, end);
		if (f.upcoming)
			alert(
				'Past event cleanup',
				'Move Shopify post to Past Events',
				adminArticle || publicDetails,
				end
			);
	}
	return {
		p,
		f,
		href,
		publicDetails,
		social,
		adminArticle,
		checks,
		percent,
		complete,
		total: required.length,
		event,
		active,
		past,
		alerts
	};
}
export type Readiness = ReturnType<typeof readiness>;
