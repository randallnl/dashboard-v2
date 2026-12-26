import type { Vote } from '$lib/types/domain';
import type { Database } from './types';

export class VoteRepository {
	constructor(private readonly db: Database) {}

	async archive(vote: Vote, adminId: string) {
		await this.db
			.prepare(
				'INSERT INTO vote_motion_archive (vote_key,motion_json,archived_by,archived_at) VALUES (?1,?2,?3,?4) ON CONFLICT(vote_key) DO NOTHING'
			)
			.bind(vote.id, JSON.stringify(vote), adminId, new Date().toISOString())
			.run();
	}

	async archivedKeys() {
		const rows = await this.db
			.prepare('SELECT vote_key FROM vote_motion_archive')
			.all<{ vote_key: string }>();
		return new Set(rows.results.map((row) => row.vote_key));
	}

	async archivedMotions() {
		const rows = await this.db
			.prepare('SELECT motion_json,archived_at FROM vote_motion_archive ORDER BY archived_at DESC')
			.all<{ motion_json: string; archived_at: string }>();
		return rows.results.map((row) => ({
			...(JSON.parse(row.motion_json) as Vote),
			archivedAt: row.archived_at
		}));
	}

	async reserve(memberId: string, voteKey: string): Promise<boolean> {
		const result = await this.db
			.prepare(
				`INSERT OR IGNORE INTO vote_submissions (member_id, vote_key)
				 SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM vote_motion_archive WHERE vote_key=?2)`
			)
			.bind(memberId, voteKey)
			.run();
		return result.meta.changes === 1;
	}

	async complete(
		memberId: string,
		voteKey: string,
		response: string,
		mondayItemId: string
	): Promise<void> {
		await this.db
			.prepare(
				`UPDATE vote_submissions
				 SET response = ?3, monday_item_id = ?4
				 WHERE member_id = ?1 AND vote_key = ?2`
			)
			.bind(memberId, voteKey, response, mondayItemId)
			.run();
	}

	async release(memberId: string, voteKey: string): Promise<void> {
		await this.db
			.prepare(
				`DELETE FROM vote_submissions
				 WHERE member_id = ?1 AND vote_key = ?2 AND monday_item_id = ''`
			)
			.bind(memberId, voteKey)
			.run();
	}
}
