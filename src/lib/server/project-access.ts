import { isCoLabMember, isVolunteerMember } from '$lib/auth/capabilities';
import type { Member, MemberCapabilities, ProjectEventRecord } from '$lib/types/domain';

// Prefer host and volunteer labels when someone also has tag access.
// Tags only grant project visibility, never a volunteer assignment.
const assignments = `
 SELECT event_id, 1 AS hosting FROM project_event_hosts
 WHERE source='project' AND member_id=?1
 UNION ALL
 SELECT event_id, 0 AS hosting FROM event_volunteer_signups
 WHERE source='project' AND member_id=?1 AND status='Signed up'
 UNION ALL
 SELECT project_id AS event_id, -1 AS hosting FROM project_tag_access WHERE member_id=?1
 UNION ALL
 SELECT project_id AS event_id, -1 AS hosting FROM project_owner_access WHERE member_id=?1`;

type AssignedProject = Pick<
	ProjectEventRecord,
	'id' | 'source' | 'title' | 'status' | 'dateValue' | 'location'
> & { communityLed: number | null; hosting: number | null };

export async function memberProjects(
	db: D1Database,
	member: Pick<Member, 'id' | 'membershipType'>
) {
	const rows = await db
		.prepare(
			`
 WITH assigned AS (${assignments})
 SELECT p.id,p.source,p.title,p.status,p.date_value AS dateValue,p.location,json_extract(p.record_json,'$.communityLed') AS communityLed,MAX(a.hosting) AS hosting
 FROM project_event_records p LEFT JOIN assigned a ON p.source='project' AND p.id=a.event_id
 WHERE (p.source='project' AND (a.event_id IS NOT NULL OR (?2=1 AND
   (lower(trim(p.location))='colab' OR (p.admin_only=0 AND json_extract(p.record_json,'$.communityLed')=1)))))
    OR (p.source='community' AND ?2=1 AND p.admin_only=0)
 GROUP BY p.source,p.id
 ORDER BY CASE WHEN p.date_value >= date('now') THEN 0 WHEN p.date_value='' THEN 1 ELSE 2 END,
 CASE WHEN p.date_value >= date('now') THEN p.date_value END,
 p.date_value DESC,p.title COLLATE NOCASE`
		)
		.bind(member.id, isCoLabMember(member) ? 1 : 0)
		.all<AssignedProject>();
	return rows.results;
}

export async function assignedProjectIds(db: D1Database, memberId: string) {
	const rows = await db.prepare(assignments).bind(memberId).all<{ event_id: string }>();
	return new Set(rows.results.map((r) => r.event_id));
}

export async function canViewProject(
	db: D1Database,
	record: Pick<ProjectEventRecord, 'id' | 'source' | 'adminOnly' | 'openToVolunteers' | 'location'>,
	member: Pick<Member, 'id' | 'membershipType'>,
	capabilities: Pick<MemberCapabilities, 'isAdmin' | 'canManageProjects'>,
	assignedIds?: ReadonlySet<string>
) {
	if (record.source !== 'project') return !record.adminOnly || capabilities.isAdmin;
	if (capabilities.canManageProjects || capabilities.isAdmin || record.openToVolunteers)
		return true;
	if (isCoLabMember(member) && record.location.trim().toLowerCase() === 'colab') return true;
	if (!record.adminOnly && !isVolunteerMember(member)) return true;
	if (assignedIds) return assignedIds.has(record.id);
	const assigned = await db
		.prepare(`SELECT 1 FROM (${assignments}) WHERE event_id=?2 LIMIT 1`)
		.bind(member.id, record.id)
		.first();
	return !!assigned;
}

// Viewing an open project alone does not grant access to its shared inbox or Drive tools.
export async function canUseProjectTools(
	db: D1Database,
	projectId: string,
	memberId: string,
	canManageProjects: boolean,
	isViewingAs: boolean
) {
	if (isViewingAs) return false;
	return canViewProjectTools(db, projectId, memberId, canManageProjects);
}

export async function canViewProjectTools(
	db: D1Database,
	projectId: string,
	memberId: string,
	canManageProjects: boolean
) {
	if (canManageProjects) return true;
	const volunteer = await db
		.prepare(
			"SELECT 1 FROM event_volunteer_signups WHERE source='project' AND event_id=?1 AND member_id=?2 AND status='Signed up'"
		)
		.bind(projectId, memberId)
		.first();
	return !!volunteer;
}

// Unlike project visibility, access to applications requires an explicit assignment.
export async function assignedSubmissionGroups(
	db: D1Database,
	member: Pick<Member, 'id' | 'membershipType'>,
	projectId = ''
) {
	if (!isCoLabMember(member)) return [];
	const rows = await db
		.prepare(
			`
 SELECT l.group_id AS id,l.group_title AS title,l.project_id AS projectId
 FROM submission_project_links l
 JOIN project_event_records p ON p.id=l.project_id AND p.source='project'
 WHERE (?2='' OR l.project_id=?2) AND l.project_id IN (
 SELECT event_id FROM event_volunteer_signups WHERE source='project' AND member_id=?1
 AND status='Signed up' AND confirmed_assignment=1
 )
 ORDER BY l.group_title COLLATE NOCASE`
		)
		.bind(member.id, projectId)
		.all<{ id: string; title: string; projectId: string }>();
	return rows.results;
}
