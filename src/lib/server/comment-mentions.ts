import { memberCapabilities } from '$lib/auth/capabilities';
import { canViewProject, assignedProjectIds } from '$lib/server/project-access';
import type { ProjectEventSource } from '$lib/types/domain';

type MentionEnv = Pick<
	CronEnv,
	'DB' | 'EMAIL' | 'DASHBOARD_URL' | 'LOGIN_FROM_EMAIL' | 'LOGIN_FROM_NAME'
>;
type Mention = {
	commentId: string;
	memberId: string;
	membershipType: string;
	email: string;
	source: ProjectEventSource;
	eventId: string;
	author: string;
	title: string;
	body: string;
	location: string;
	adminOnly: number;
	communityLed?: number;
	openToVolunteers: number;
};
const select = `SELECT n.comment_id AS commentId,n.member_id AS memberId,m.membership_type AS membershipType,m.email,
 c.source,c.event_id AS eventId,c.author_label AS author,p.title,substr(c.body,1,500) AS body,
 p.location,json_extract(p.record_json,'$.communityLed') AS communityLed,p.admin_only AS adminOnly,p.open_to_volunteers AS openToVolunteers
 FROM comment_mentions n JOIN project_event_comments c ON c.id=n.comment_id
 JOIN project_event_records p ON p.source=c.source AND p.id=c.event_id
 JOIN member_directory m ON m.id=n.member_id`;

function href(row: Mention) {
	return (
		'/items/' +
		row.source +
		'/' +
		encodeURIComponent(row.eventId) +
		'#comment-' +
		encodeURIComponent(row.commentId)
	);
}
function preview(text: string, limit: number) {
	const clean = text.replace(/\s+/gu, ' ').trim();
	return clean.length > limit ? clean.slice(0, limit - 1) + '…' : clean;
}
function escape(text: string) {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}
export function mentionEmail(row: Mention, base: string) {
	const url = new URL(href(row), base).href;
	const home = new URL('/', base).href;
	const subject = preview(row.author + ' mentioned you in ' + row.title, 150);
	const excerpt = preview(row.body, 220);
	return {
		subject,
		text:
			subject +
			'\n\n' +
			excerpt +
			'\n\nView and reply\n' +
			url +
			'\n\nSigned out? Sign in and open your dashboard notifications at ' +
			home,
		html: `<div style="font:16px/1.5 Arial,sans-serif;color:#194639;max-width:540px"><p>Queerlective · CoLab</p><h2>${escape(subject)}</h2><blockquote style="margin:20px 0;padding:16px;background:#f0f6ed">${escape(excerpt)}</blockquote><a style="display:inline-block;background:#194639;color:white;padding:10px 18px;border-radius:8px;text-decoration:none" href="${escape(url)}">View &amp; reply</a><p style="font-size:13px">Signed out? <a href="${escape(home)}">Sign in</a> and open your dashboard notifications.</p></div>`
	};
}

async function visible(db: D1Database, row: Mention, assigned?: Set<string>) {
	const member = { id: row.memberId, membershipType: row.membershipType };
	const caps = memberCapabilities(member);
	if ((row.source === 'community' || row.communityLed) && caps.isRetailOnly) return false;
	return canViewProject(
		db,
		{
			id: row.eventId,
			source: row.source,
			location: row.location,
			adminOnly: !!row.adminOnly,
			openToVolunteers: !!row.openToVolunteers
		},
		member,
		caps,
		assigned
	);
}

export async function mentionNotices(db: D1Database, memberId: string) {
	const { results } = await db
		.prepare(
			select +
				`
 LEFT JOIN notification_reads r ON r.member_id=n.member_id AND r.notification_key='mention:'||n.comment_id
 WHERE n.member_id=?1 AND (r.notification_key IS NULL OR datetime(c.created_at)>=datetime('now','-30 days'))
 ORDER BY r.notification_key IS NULL DESC,c.created_at DESC`
		)
		.bind(memberId)
		.all<Mention>();
	if (!results.length) return [];
	const assigned = await assignedProjectIds(db, memberId);
	const notices = [];
	for (const row of results) {
		if (await visible(db, row, assigned))
			notices.push({
				id: 'mention:' + row.commentId,
				kind: 'mention',
				title: row.author + ' mentioned you in ' + row.title,
				detail: preview(row.body, 110),
				href: href(row),
				action: 'View & reply'
			});
	}
	return notices;
}

export async function deliverMentions(env: MentionEnv, commentId = '') {
	const now = Date.now();
	const { results } = await env.DB.prepare(
		select +
			`
 WHERE n.email_status='pending' AND n.attempts<5 AND n.retry_at<=?1 AND (?2='' OR n.comment_id=?2)
 ORDER BY n.retry_at,c.created_at LIMIT 40`
	)
		.bind(now, commentId)
		.all<Mention>();
	for (const row of results) {
		const claim = await env.DB.prepare(
			`UPDATE comment_mentions SET attempts=attempts+1,retry_at=?1+600000
 WHERE comment_id=?2 AND member_id=?3 AND email_status='pending' AND attempts<5 AND retry_at<=?1`
		)
			.bind(now, row.commentId, row.memberId)
			.run();
		if (!claim.meta.changes) continue;
		try {
			const send = !!row.email.trim() && (await visible(env.DB, row));
			if (send)
				await env.EMAIL.send({
					from: { email: env.LOGIN_FROM_EMAIL, name: env.LOGIN_FROM_NAME },
					to: row.email.trim(),
					...mentionEmail(row, env.DASHBOARD_URL)
				});
			await env.DB.prepare(
				'UPDATE comment_mentions SET email_status=?1 WHERE comment_id=?2 AND member_id=?3'
			)
				.bind(send ? 'sent' : 'skipped', row.commentId, row.memberId)
				.run();
		} catch {
			console.error(
				JSON.stringify({
					event: 'comment_mention_delivery_failed',
					commentId: row.commentId,
					memberId: row.memberId
				})
			);
		}
	}
}
