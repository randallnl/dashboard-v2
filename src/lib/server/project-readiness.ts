import type { ProjectFacts } from '$lib/project-readiness';
import { OBJECTION_RESPONSE } from '$lib/server/monday/votes';

export async function projectFacts(db: D1Database, admin: boolean, blog: string) {
	const { results } = await db
		.prepare(
			`
 WITH activity AS (
 SELECT source,event_id,max(created_at) AS changed FROM (
 SELECT source,event_id,created_at FROM project_event_change_log
 UNION ALL SELECT source,event_id,created_at FROM project_event_comments
 ) GROUP BY source,event_id
 )
 SELECT p.source||':'||p.id AS key, a.changed,
 coalesce(h.member_id,'')<>'' AS hosted, l.project_id IS NOT NULL AS listed,
 s.public_url AS shopify,s.blog_handle=?1 AS upcoming,s.article_id AS article,
 d.event_id AS discord,d.guild_id AS guild,d.announcement_id AS announcement,
 post.status AS social, post.id AS socialId,
 (SELECT group_concat(requirement) FROM project_readiness_exclusions WHERE project_id=p.id AND p.source='project') AS skipped,
 EXISTS(SELECT 1 FROM vote_motion_archive WHERE vote_key=p.source||':'||p.id) AS archived,
 EXISTS(SELECT 1 FROM vote_submissions WHERE vote_key=p.source||':'||p.id AND response=?2) AS objected
 FROM project_event_records p
 LEFT JOIN social_posts post ON post.id=(
 SELECT id FROM social_posts WHERE project_source=p.source AND project_id=p.id
 ORDER BY CASE status WHEN 'published' THEN 1 WHEN 'scheduled' THEN 2 WHEN 'review' THEN 3 ELSE 4 END, updated_at DESC LIMIT 1
 )
 LEFT JOIN activity a ON a.source=p.source AND a.event_id=p.id
 LEFT JOIN project_event_hosts h ON h.source=p.source AND h.event_id=p.id
 LEFT JOIN project_quick_links l ON p.source='project' AND l.project_id=p.id
 LEFT JOIN project_shopify_event_posts s ON p.source='project' AND s.project_id=p.id
 LEFT JOIN project_discord_events d ON p.source='project' AND d.project_id=p.id
 WHERE p.source='project' OR (?3=1 OR p.admin_only=0)
 `
		)
		.bind(blog, OBJECTION_RESPONSE, Number(admin))
		.all<ProjectFacts>();
	return Object.fromEntries(results.map((row) => [row.key, row]));
}
