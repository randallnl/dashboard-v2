import { abbreviatedName } from '$lib/activity-name';
import type { CoLabActivity, DashboardActivity, DashboardActivityKind } from '$lib/types/domain';
import type { Database } from './types';

type ActivityRow = {
	id: string;
	kind: DashboardActivityKind;
	source: DashboardActivity['source'];
	event_id: string;
	title: string;
	summary: string;
	author_label: string;
	created_at: string;
};

function mapActivity(row: ActivityRow): DashboardActivity {
	return {
		id: row.id,
		kind: row.kind,
		source: row.source,
		eventId: row.event_id,
		title: row.title,
		summary: row.summary,
		authorLabel: row.author_label,
		createdAt: row.created_at
	};
}

export class ProjectActivityRepository {
	constructor(private readonly db: Database) {}

	async listCoLabRecent(limit = 20): Promise<CoLabActivity[]> {
		const result = await this.db.prepare(
			`SELECT 'retail:' || id AS id, 'Retail' AS kind, vendor, summary, created_at, actor_label AS actor FROM retail_activity
			 UNION ALL
			 SELECT 'checkin:' || id, 'Check-in', '', summary, created_at, actor_label FROM colab_checkins
			 ORDER BY created_at DESC, id DESC LIMIT ?`
		).bind(limit).all<CoLabActivity>();
		return result.results.map(entry => ({
			...entry,
			actor: entry.actor === 'Faire email intake' || entry.actor === 'Unlisted member'
				? entry.actor : abbreviatedName(entry.actor) || 'Not recorded'
		}));
	}

	async listRecent(limit = 16): Promise<DashboardActivity[]> {
		const result = await this.db
			.prepare(
				// D1 permits five terms per compound SELECT. Materialize the operations feed
				// separately so the outer query can still order and limit all sources together.
				`WITH operations_activity(id,kind,source,event_id,title,summary,author_label,created_at) AS MATERIALIZED (
					SELECT 'checkin:' || id, 'colab_checkin', 'colab', '', 'CoLab check-in', summary, actor_label, created_at
					FROM colab_checkins

					UNION ALL

					SELECT 'retail:' || r.id,'retail_action','retail','',r.title,r.summary,
						COALESCE(NULLIF(r.actor_label,''),member.preferred_name,''),r.created_at
					FROM retail_activity r LEFT JOIN member_directory member ON member.id=r.member_id

					UNION ALL

					SELECT 'finance:' || activity.id, 'finance_reconciliation', 'finance',
						activity.month, activity.account_label || ' · ' || activity.month,
						activity.summary, COALESCE(NULLIF(member.preferred_name, ''), 'Admin'), activity.created_at
					FROM finance_reconciliation_activity activity
					LEFT JOIN member_directory member ON member.id = activity.member_id
				)
				SELECT * FROM (
					SELECT
						'project-created:' || record.id AS id,
						'project_created' AS kind,
						record.source AS source,
						record.id AS event_id,
						record.title AS title,
						'Added to the project board.' AS summary,
						'' AS author_label,
						json_extract(record.record_json, '$.creationLog') AS created_at
					FROM project_event_records record
					WHERE record.source = 'project'
						AND trim(COALESCE(json_extract(record.record_json, '$.creationLog'), '')) <> ''

					UNION ALL

					SELECT * FROM operations_activity

					UNION ALL

					SELECT
						'project-change:' || change_log.id AS id,
						'project_changed' AS kind,
						change_log.source AS source,
						change_log.event_id AS event_id,
						change_log.title AS title,
						change_log.summary AS summary,
						'' AS author_label,
						change_log.created_at AS created_at
					FROM project_event_change_log change_log

					UNION ALL

					SELECT
						'comment:' || comment.id AS id,
						CASE WHEN comment.id LIKE 'monday:%' THEN 'monday_update' WHEN comment.id LIKE 'task-comment:%' THEN 'task_comment' WHEN comment.id LIKE 'task-update:%' THEN 'task_update' ELSE 'comment' END AS kind,
						comment.source AS source,
						comment.event_id AS event_id,
						record.title AS title,
						substr(comment.body, 1, 280) AS summary,
						comment.author_label AS author_label,
						comment.created_at AS created_at
					FROM project_event_comments comment
					INNER JOIN project_event_records record
						ON record.source = comment.source AND record.id = comment.event_id

					UNION ALL

					SELECT
						'task-comment:' || record.id || ':' || json_extract(task_comment.value, '$.id') AS id,
						'task_comment' AS kind,
						record.source AS source,
						record.id AS event_id,
						record.title AS title,
						'Task: ' || COALESCE(json_extract(task.value, '$.title'), 'Untitled task') || ' · ' ||
							substr(json_extract(task_comment.value, '$.body'), 1, 280) AS summary,
						COALESCE(json_extract(task_comment.value, '$.author'), '') AS author_label,
						json_extract(task_comment.value, '$.createdAt') AS created_at
					FROM project_event_records record
					CROSS JOIN json_each(record.record_json, '$.tasks') task
					CROSS JOIN json_each(task.value, '$.comments') task_comment
					WHERE record.source = 'project'
						AND NOT EXISTS (SELECT 1 FROM project_event_comments c WHERE c.id = 'task-comment:' || record.id || ':' || json_extract(task_comment.value, '$.id'))
						AND trim(COALESCE(json_extract(task_comment.value, '$.body'), '')) <> ''
						AND trim(COALESCE(json_extract(task_comment.value, '$.createdAt'), '')) <> ''
				)
				ORDER BY created_at DESC, id DESC
				LIMIT ?1`
			)
			.bind(Math.min(Math.max(limit, 1), 40))
			.all<ActivityRow>();
		return result.results.map(mapActivity);
	}
}
