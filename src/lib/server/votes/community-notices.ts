import { isCoLabMember } from '$lib/auth/capabilities';
import { votePath } from '$lib/community-consent';
import type { Member } from '$lib/types/domain';

type Recipient = Pick<Member, 'id' | 'membershipType' | 'email'>;
type Proposal = {
	source: 'project' | 'community';
	id: string;
	title: string;
	date_value: string;
	location: string;
	announced: number;
};
type NoticeEnv = Pick<
	CronEnv,
	'DB' | 'DASHBOARD_URL' | 'EMAIL' | 'LOGIN_FROM_EMAIL' | 'LOGIN_FROM_NAME'
>;

export function recipients(directory: Recipient[]) {
	return directory.filter(
		(m) => isCoLabMember(m) || m.membershipType.trim().toLowerCase() === 'admin'
	);
}

export function proposalMessage(event: Proposal, base: string) {
	const link = new URL(votePath('community:' + event.id), base).href;
	return {
		subject: 'CoLab event proposal · ' + event.title.replace(/[\r\n]+/g, ' ').slice(0, 120),
		text: [
			'A community event is ready for review.',
			'',
			event.title,
			[event.date_value, event.location].filter(Boolean).join(' · '),
			'',
			'If you have a concern, select “Don’t approve” and leave a comment. One objection pauses automatic approval. If you have no objection, no response is needed.',
			'The 48-hour review period starts once notifications have been sent. The dashboard shows the deadline.',
			'',
			'Sign in to review the proposal and respond:',
			link
		].join('\n')
	};
}

export async function notifyCommunityMembers(
	env: NoticeEnv,
	filter: { eventId?: string; syncedAt?: string } = {}
) {
	const { results: events } = await env.DB.prepare(
		`
 SELECT p.source,p.id,p.title,p.date_value,p.location,
 EXISTS(SELECT 1 FROM discord_vote_notifications d WHERE d.vote_key='community:'||p.id AND d.status='sent') AS announced
 FROM project_event_records p WHERE (p.source='community' OR (p.source='project' AND json_extract(p.record_json,'$.communityLed')=1)) AND lower(trim(p.status))='pending'
 AND p.consent_started_at='' AND p.admin_only=0
 AND (?1='' OR p.id=?1) AND (?2='' OR p.synced_at>=?2)
 AND NOT EXISTS (SELECT 1 FROM vote_motion_archive WHERE vote_key='community:'||p.id)`
	)
		.bind(filter.eventId ?? '', filter.syncedAt ?? '')
		.all<Proposal>();
	const summary = { proposals: events.length, sent: 0, pending: 0, started: 0 };
	if (!events.length) return summary;
	const { results } = await env.DB.prepare(
		'SELECT id,email,membership_type AS membershipType FROM member_directory'
	).all<Recipient>();
	const members = recipients(results);
	if (!members.length) throw new Error('No eligible community event recipients');
	for (const event of events) {
		let ready = !!event.announced;
		const { results: sent } = await env.DB.prepare(
			'SELECT member_id FROM community_consent_emails WHERE event_id=? AND sent_at IS NOT NULL'
		)
			.bind(event.id)
			.all<{ member_id: string }>();
		const delivered = new Set(sent.map((row) => row.member_id));
		for (const member of members) {
			if (delivered.has(member.id)) continue;
			const to = member.email.trim();
			if (!to) {
				ready = false;
				console.warn(
					JSON.stringify({
						event: 'community_consent_missing_email',
						eventId: event.id,
						memberId: member.id
					})
				);
				continue;
			}
			// Claim each recipient separately. An interrupted send becomes retryable after ten minutes.
			const now = Date.now();
			const claim = await env.DB.prepare(
				`INSERT INTO community_consent_emails(event_id,member_id,reserved_at)
 SELECT ?1,?2,?3 WHERE NOT EXISTS (SELECT 1 FROM vote_motion_archive WHERE vote_key='community:'||?1)
 ON CONFLICT(event_id,member_id) DO UPDATE SET reserved_at=excluded.reserved_at
 WHERE sent_at IS NULL AND reserved_at <= ?3-600000`
			)
				.bind(event.id, member.id, now)
				.run();
			if (!claim.meta.changes) {
				ready = false;
				continue;
			}
			try {
				await env.EMAIL.send({
					to,
					from: { email: env.LOGIN_FROM_EMAIL, name: env.LOGIN_FROM_NAME },
					...proposalMessage(event, env.DASHBOARD_URL)
				});
				const saved = await env.DB.prepare(
					'UPDATE community_consent_emails SET sent_at=? WHERE event_id=? AND member_id=? AND reserved_at=?'
				)
					.bind(new Date().toISOString(), event.id, member.id, now)
					.run();
				if (!saved.meta.changes) ready = false;
				else {
					delivered.add(member.id);
					summary.sent++;
				}
			} catch {
				ready = false;
				console.error(
					JSON.stringify({
						event: 'community_consent_email_failed',
						eventId: event.id,
						memberId: member.id
					})
				);
			}
		}
		summary.pending += members.filter((member) => !delivered.has(member.id)).length;
		if (ready) {
			const started = await env.DB.prepare(
				"UPDATE project_event_records SET consent_started_at=? WHERE source=? AND id=? AND (source='community' OR json_extract(record_json,'$.communityLed')=1) AND consent_started_at='' AND lower(trim(status))='pending'"
			)
				.bind(new Date().toISOString(), event.source, event.id)
				.run();
			if (started.meta.changes) summary.started++;
		}
	}
	return summary;
}
