import type { Database } from './types';

export class NotificationRepository {
	constructor(private readonly db: Database) {}

	async listEventCleanup(today: string, upcomingBlog: string) {
		const result = await this.db
			.prepare(
				`
			SELECT e.id, e.title, coalesce(nullif(e.end_date_value, ''), e.date_value) AS eventDate,
			       q.project_id IS NOT NULL AS onLinks, p.article_id AS articleId
			FROM project_event_records e
			LEFT JOIN project_quick_links q ON q.project_id = e.id
			LEFT JOIN project_shopify_event_posts p ON p.project_id = e.id AND p.blog_handle = ?2
			WHERE e.source = 'project' AND (q.project_id IS NOT NULL OR p.article_id IS NOT NULL)
			  AND date(coalesce(nullif(e.end_date_value, ''), e.date_value), '+2 days') <= ?1
			ORDER BY eventDate DESC, e.id
		`
			)
			.bind(today, upcomingBlog)
			.all<{
				id: string;
				title: string;
				eventDate: string;
				onLinks: number;
				articleId: string | null;
			}>();
		return result.results;
	}

	async listReadKeys(memberId: string): Promise<string[]> {
		const result = await this.db
			.prepare(
				`SELECT notification_key
				 FROM notification_reads
				 WHERE member_id = ?1`
			)
			.bind(memberId)
			.all<{ notification_key: string }>();
		return result.results.map((row) => row.notification_key);
	}

	async markRead(memberId: string, notificationKey: string): Promise<void> {
		await this.markManyRead(memberId, [notificationKey]);
	}

	async markManyRead(memberId: string, notificationKeys: string[]): Promise<void> {
		if (notificationKeys.length === 0) return;
		const statement = `INSERT INTO notification_reads (member_id, notification_key, read_at)
			 VALUES (?1, ?2, CURRENT_TIMESTAMP)
			 ON CONFLICT(member_id, notification_key)
			 DO UPDATE SET read_at = CURRENT_TIMESTAMP`;
		await this.db.batch(
			notificationKeys.map((notificationKey) =>
				this.db.prepare(statement).bind(memberId, notificationKey)
			)
		);
	}
}
