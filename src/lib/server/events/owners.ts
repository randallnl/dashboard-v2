import type { MondayClient } from '$lib/server/monday/client';
import type { ProjectEventRecord } from '$lib/types/domain';

type Account = { id: string; email: string | null };
export async function syncOwnerAccess(
	db: D1Database,
	monday: Pick<MondayClient, 'request'>,
	records: ProjectEventRecord[]
) {
	const byUser = new Map<string, string[]>();
	for (const event of records) {
		if (event.source !== 'project') continue;
		const ids = event.record._ownerIds;
		if (!Array.isArray(ids)) continue;
		for (const id of ids) {
			if (typeof id !== 'string' || !/^\d+$/.test(id)) continue;
			const projects = byUser.get(id) ?? [];
			projects.push(event.id);
			byUser.set(id, projects);
		}
	}
	// Monday user IDs and dashboard membership item IDs belong to separate directories.
	const ids = [...byUser.keys()];
	const links: { project: string; email: string }[] = [];
	for (let i = 0; i < ids.length; i += 50) {
		const batch = ids.slice(i, i + 50);
		try {
			const { users } = await monday.request<{ users: Account[] }>(
				'query ProjectOwners($ids:[ID!]!){users(ids:$ids,limit:50){id email}}',
				{ ids: batch }
			);
			for (const user of users) {
				const email = user.email?.trim().toLowerCase();
				if (!email || !email.includes('@') || !batch.includes(String(user.id))) continue;
				for (const project of byUser.get(String(user.id)) ?? []) links.push({ project, email });
			}
		} catch {
			// Unresolved accounts must not keep stale permissions or break unrelated event syncs.
			console.warn(JSON.stringify({ event: 'project_owner_lookup_failed', count: batch.length }));
		}
	}
	const statements = [db.prepare('DELETE FROM project_owner_access')];
	for (let i = 0; i < links.length; i += 400) {
		statements.push(
			db
				.prepare(
					`
 WITH addresses AS (
 SELECT id, lower(trim(email)) AS address FROM member_directory
 UNION SELECT m.id,lower(trim(j.value)) FROM member_directory m,json_each(m.other_emails_json) j WHERE j.type='text'
 ), unique_members AS (
 SELECT address,min(id) AS member_id FROM addresses WHERE address<>'' GROUP BY address HAVING count(*)=1
 )
 INSERT OR IGNORE INTO project_owner_access(project_id,member_id)
 SELECT json_extract(l.value,'$.project'),m.member_id FROM json_each(?1) l JOIN unique_members m
 ON m.address=json_extract(l.value,'$.email')`
				)
				.bind(JSON.stringify(links.slice(i, i + 400)))
		);
	}
	await db.batch(statements);
}
