import { completedProjectStatuses } from '$lib/project-status';
import { taskActivity } from './task-activity';
import type { ProjectEventRecord, ProjectEventSource } from '$lib/types/domain';
import { mapProjectEventRow } from './mappers';
import type { Database, ProjectEventRecordRow } from './types';

export type ProjectEventFilters = {
	source?: ProjectEventSource;
	status?: string;
	fromDate?: string;
	throughDate?: string;
	search?: string;
	includeAdminOnly?: boolean;
	includeManagedProjects?: boolean;
	includeCoLabProjects?: boolean;
	sort?: ProjectEventSort;
};

export type ProjectEventSort =
	'upcoming' | 'date-desc' | 'date-asc' | 'title' | 'status' | 'priority';

// Project managers can see private projects. Private community records still require admin access.
function accessFilter(filters: ProjectEventFilters, parameter: number) {
	const projects = filters.includeManagedProjects ? " OR source = 'project'" : '';
	return `(?${parameter} = 1 OR admin_only = 0${projects})`;
}

export type ProjectEventPage = {
	records: ProjectEventRecord[];
	total: number;
	page: number;
	pageSize: number;
	statuses: string[];
	statusCounts: { status: string; total: number }[];
};

function recordValue(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	if (typeof value === 'string') return value;
	if (value === undefined || value === null) return '';
	return JSON.stringify(value) ?? '';
}

function changeSummary(previous: ProjectEventRecord, next: ProjectEventRecord): string {
	const changes: string[] = [];
	if (previous.title !== next.title) changes.push('title');
	if (previous.status !== next.status) changes.push('status');
	if (previous.dateValue !== next.dateValue || previous.endDateValue !== next.endDateValue)
		changes.push('dates');
	if (previous.location !== next.location) changes.push('location');
	if (previous.owner !== next.owner) changes.push('owner');
	for (const field of [
		['description', 'description'],
		['priority', 'priority'],
		['category', 'category'],
		['strategicGoal', 'strategic goal'],
		['attendees', 'attendees'],
		...(next.source === 'community' ? [['tasks', 'tasks'] as const] : [])
	] as const) {
		if (recordValue(previous.record, field[0]) !== recordValue(next.record, field[0])) {
			changes.push(field[1]);
		}
	}
	// Location changes are useful on the project itself, but are too low-signal for the
	// dashboard-wide activity feed and can be caused by a source-column remap.
	if (changes.length === 1 && changes[0] === 'location') return '';
	if (!changes.length) return '';
	if (changes.length === 1) return `Updated ${changes[0]}.`;
	if (changes.length === 2) return `Updated ${changes[0]} and ${changes[1]}.`;
	return `Updated ${changes.slice(0, 2).join(', ')}, and ${changes.length - 2} more detail${
		changes.length === 3 ? '' : 's'
	}.`;
}

export class ProjectEventRepository {
	constructor(private readonly db: Database) {}

	async upsert(event: ProjectEventRecord, actor = 'Monday sync'): Promise<void> {
		const existing = await this.findById(event.source, event.id);
		const write = this.db
			.prepare(
				`INSERT INTO project_event_records (
					id, source, title, date_value, end_date_value, status, location,
					owner, admin_only, record_json, synced_at, consent_started_at
				) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11,
					CASE WHEN ?2='project' AND json_extract(?10,'$.communityLed')=1
						AND lower(trim(?6))='pending' THEN '' END)
				ON CONFLICT(source, id) DO UPDATE SET
					consent_started_at = coalesce(project_event_records.consent_started_at, excluded.consent_started_at),
					title = excluded.title,
					date_value = excluded.date_value,
					end_date_value = excluded.end_date_value,
					status = excluded.status,
					location = excluded.location,
					owner = excluded.owner,
					admin_only = excluded.admin_only,
					record_json = CASE WHEN json_extract(project_event_records.record_json, '$.selectedPosterFileId') IS NOT NULL
						THEN json_set(excluded.record_json, '$.selectedPosterFileId', json_extract(project_event_records.record_json, '$.selectedPosterFileId'),
							'$.posterUrl', json_extract(project_event_records.record_json, '$.posterUrl'))
						ELSE excluded.record_json END,
					synced_at = excluded.synced_at`
			)
			.bind(
				event.id,
				event.source,
				event.title,
				event.dateValue,
				event.endDateValue,
				event.status,
				event.location,
				event.owner,
				event.adminOnly ? 1 : 0,
				JSON.stringify(event.record),
				event.syncedAt
			);
		const notes = existing ? taskActivity(existing, event, actor) : [];
		if (notes.length) {
			const insert = this.db.prepare(`INSERT OR IGNORE INTO project_event_comments
				(id,source,event_id,member_id,author_label,body,mentions_json,created_at)
				VALUES (?,'project',?,'system:task',?,?,'[]',?)`);
			await this.db.batch([
				write,
				...notes.map((note) => insert.bind(note.id, event.id, note.author, note.body, note.date))
			]);
		} else {
			await write.run();
		}
		const summary = existing ? changeSummary(existing, event) : '';
		if (summary) {
			await this.db
				.prepare(
					`INSERT INTO project_event_change_log (
						id, source, event_id, title, summary, created_at
					) VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
				)
				.bind(
					crypto.randomUUID(),
					event.source,
					event.id,
					event.title,
					summary,
					event.syncedAt || new Date().toISOString()
				)
				.run();
		}
	}

	async findById(source: ProjectEventSource, id: string): Promise<ProjectEventRecord | null> {
		const row = await this.db
			.prepare(
				`SELECT * FROM project_event_records
				 WHERE source = ?1 AND id = ?2
				 LIMIT 1`
			)
			.bind(source, id)
			.first<ProjectEventRecordRow>();

		return row ? mapProjectEventRow(row) : null;
	}

	async list(filters: ProjectEventFilters = {}): Promise<ProjectEventRecord[]> {
		const source = filters.source ?? '';
		const status = filters.status ?? '';
		const fromDate = filters.fromDate ?? '';
		const includeAdminOnly = filters.includeAdminOnly ? 1 : 0;
		const result = await this.db
			.prepare(
				`SELECT * FROM project_event_records
				 WHERE (?1 = '' OR source = ?1)
				   AND (?2 = '' OR status = ?2)
				   AND (?3 = '' OR date_value >= ?3)
				   AND (${accessFilter(filters, 4)} OR (?5=1 AND source='project' AND lower(trim(location))='colab'))
				 ORDER BY date_value ASC, title ASC`
			)
			.bind(source, status, fromDate, includeAdminOnly, filters.includeCoLabProjects ? 1 : 0)
			.all<ProjectEventRecordRow>();

		return result.results.map(mapProjectEventRow);
	}

	async communityProposals(): Promise<ProjectEventRecord[]> {
		const rows = await this.db.prepare(
			`SELECT * FROM project_event_records p
			 WHERE (p.source='community' OR (p.source='project' AND json_extract(p.record_json,'$.communityLed')=1))
			   AND p.admin_only=0 AND lower(trim(p.status))='pending'`
		).all<ProjectEventRecordRow>();
		return rows.results.map(mapProjectEventRow);
	}

	async listPage(
		filters: ProjectEventFilters & { hideCompleted?: boolean } = {},
		page = 1,
		pageSize = 24
	): Promise<ProjectEventPage> {
		const source = filters.source ?? '';
		const status = filters.status ?? '';
		const fromDate = filters.fromDate ?? '';
		const throughDate = filters.throughDate ?? '';
		const search = filters.search?.trim().toLocaleLowerCase('en-US') ?? '';
		const safePageSize = Math.min(Math.max(pageSize, 1), 50);
		const safePage = Math.max(page, 1);
		const offset = (safePage - 1) * safePageSize;
		const includeAdminOnly = filters.includeAdminOnly ? 1 : 0;
		const orderBy: Record<ProjectEventSort, string> = {
			upcoming: `CASE WHEN date_value >= date('now') THEN 0 ELSE 1 END ASC,
					   CASE WHEN date_value >= date('now') THEN date_value END ASC,
					   CASE WHEN date_value < date('now') THEN date_value END DESC,
					   title ASC`,
			'date-desc': `date_value DESC, title ASC`,
			'date-asc': `date_value ASC, title ASC`,
			title: `title COLLATE NOCASE ASC, date_value ASC`,
			status: `status COLLATE NOCASE ASC, date_value ASC, title ASC`,
			priority: `CASE lower(coalesce(json_extract(record_json, '$.priority'), ''))
						 WHEN 'high' THEN 0
						 WHEN 'medium' THEN 1
						 WHEN 'low' THEN 2
						 ELSE 3
					   END ASC,
					   date_value ASC,
					   title ASC`
		};
		const sort = filters.sort ?? 'upcoming';
		const excluded = JSON.stringify(filters.hideCompleted ? completedProjectStatuses : []);
		const visibility = (parameter: number) =>
			`lower(trim(status)) NOT IN (SELECT value FROM json_each(?${parameter}))`;
		const where = `WHERE (?1 = '' OR source = ?1)
				   AND (?2 = '' OR trim(status) = ?2)
				   AND (?3 = '' OR date_value >= ?3)
				   AND (?4 = '' OR date_value <= ?4)
				   AND (?5 = '' OR instr(lower(title || ' ' || owner || ' ' || location), ?5) > 0)
				   AND ${accessFilter(filters, 6)} AND ${visibility(7)}`;
		const bindings = [
			source,
			status,
			fromDate,
			throughDate,
			search,
			includeAdminOnly,
			excluded
		] as const;

		const [recordsResult, countRow, statusCountsResult] = await Promise.all([
			this.db
				.prepare(
					`SELECT * FROM project_event_records
					 ${where}
					 ORDER BY ${orderBy[sort]}
					 LIMIT ?8 OFFSET ?9`
				)
				.bind(...bindings, safePageSize, offset)
				.all<ProjectEventRecordRow>(),
			this.db
				.prepare(`SELECT COUNT(*) AS total FROM project_event_records ${where}`)
				.bind(...bindings)
				.first<{ total: number }>(),
			this.db
				.prepare(
					`SELECT trim(status) AS status, COUNT(*) AS total
					 FROM project_event_records
					 WHERE (?1 = '' OR source = ?1)
					   AND ${accessFilter(filters, 2)}
					   AND ${visibility(3)}
					 GROUP BY trim(status)
					 ORDER BY total DESC, status COLLATE NOCASE ASC`
				)
				.bind(source, includeAdminOnly, excluded)
				.all<{ status: string; total: number }>()
		]);

		return {
			records: recordsResult.results.map(mapProjectEventRow),
			total: countRow?.total ?? 0,
			page: safePage,
			pageSize: safePageSize,
			statuses: statusCountsResult.results
				.map((row) => row.status)
				.filter(Boolean)
				.sort(),
			statusCounts: statusCountsResult.results.map((row) => ({
				status: row.status,
				total: Number(row.total) || 0
			}))
		};
	}

	async listForCalendar(
		fromDate: string,
		throughDate: string,
		includeAdminOnly: boolean,
		includeCoLabProjects = false
	): Promise<ProjectEventRecord[]> {
		const result = await this.db
			.prepare(
				`SELECT * FROM project_event_records
				 WHERE date_value <> ''
				   AND date_value <= ?2
				   AND (end_date_value = '' OR end_date_value >= ?1)
				   AND (?3 = 1 OR admin_only = 0 OR (source = 'project' AND (open_to_volunteers = 1 OR (?4=1 AND lower(trim(location))='colab'))))
				 ORDER BY date_value ASC, title ASC`
			)
			.bind(fromDate, throughDate, includeAdminOnly ? 1 : 0, includeCoLabProjects ? 1 : 0)
			.all<ProjectEventRecordRow>();
		return result.results.map(mapProjectEventRow);
	}
}
