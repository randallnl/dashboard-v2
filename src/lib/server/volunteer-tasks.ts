import { fail, type Action } from '@sveltejs/kit';
import { loadMemberContext, requireWritableMemberView } from './auth/member-context';

export type Opportunity = {
	project_id: string;
	task_id: string;
	title: string;
	description: string;
	project_title: string;
	date_value: string;
	end_date_value: string;
	location: string;
	due_date: string | null;
	commitment: string;
	skills: string;
	signup_count: number;
	signed_up: number;
};

export async function listOpportunities(db: D1Database, memberId?: string) {
	const rows = await db
		.prepare(
			`SELECT t.project_id, t.task_id, t.title, t.description, t.project_title, t.date_value,
		 t.end_date_value, t.location, t.due_date, v.commitment, v.skills,
		 (SELECT COUNT(*) FROM volunteer_task_signups s WHERE s.project_id=t.project_id AND s.task_id=t.task_id) AS signup_count,
		 EXISTS(SELECT 1 FROM volunteer_task_signups s WHERE s.project_id=t.project_id AND s.task_id=t.task_id AND s.member_id=?1) AS signed_up
		 FROM open_volunteer_tasks t JOIN volunteer_tasks v USING(project_id,task_id)
		 ORDER BY COALESCE(NULLIF(due_date,''),NULLIF(date_value,''),'9999'),project_title,title`
		)
		.bind(memberId ?? null)
		.all<Opportunity>();
	return rows.results;
}

export async function projectVolunteerTasks(db: D1Database, projectId: string) {
	const rows = await db
		.prepare(
			`SELECT t.task_id,t.description,v.commitment,v.skills,
		s.member_id IS NOT NULL AS has_signup,
		COALESCE(NULLIF(trim(m.preferred_name),''),NULLIF(trim(m.first_name || ' ' || m.last_name),''),'Member') AS name
		FROM open_volunteer_tasks t JOIN volunteer_tasks v USING(project_id,task_id)
		LEFT JOIN volunteer_task_signups s USING(project_id,task_id)
		LEFT JOIN member_directory m ON m.id=s.member_id
		WHERE t.project_id=?1 ORDER BY s.created_at,s.member_id`
		)
		.bind(projectId)
		.all<
			Pick<Opportunity, 'task_id' | 'description' | 'commitment' | 'skills'> & {
				has_signup: number;
				name: string;
			}
		>();
	const tasks = new Map<
		string,
		Pick<Opportunity, 'task_id' | 'description' | 'commitment' | 'skills'> & {
			volunteers: string[];
		}
	>();
	for (const { has_signup, name, ...task } of rows.results) {
		const entry = tasks.get(task.task_id) ?? { ...task, volunteers: [] as string[] };
		if (has_signup) entry.volunteers.push(name);
		tasks.set(task.task_id, entry);
	}
	return [...tasks.values()];
}

export const taskSignup: Action = async ({ locals, platform, request }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireWritableMemberView(context);
	const form = await request.formData();
	const projectId = String(form.get('projectId') ?? '').trim();
	const taskId = String(form.get('taskId') ?? '').trim();
	const intent = form.get('intent');
	if (!projectId || !taskId || (intent !== 'join' && intent !== 'withdraw'))
		return fail(400, { message: 'Choose a task and try again.' });
	const memberId = context.viewer.id;
	if (intent === 'withdraw') {
		await env.DB.prepare(
			'DELETE FROM volunteer_task_signups WHERE project_id=?1 AND task_id=?2 AND member_id=?3'
		)
			.bind(projectId, taskId, memberId)
			.run();
		return { projectId, taskId, message: 'You’ve withdrawn from this task.' };
	}
	const result = await env.DB.prepare(
		`INSERT INTO volunteer_task_signups (project_id,task_id,member_id)
		SELECT project_id,task_id,?3 FROM open_volunteer_tasks WHERE project_id=?1 AND task_id=?2
		ON CONFLICT(project_id,task_id,member_id) DO UPDATE SET member_id=excluded.member_id`
	)
		.bind(projectId, taskId, memberId)
		.run();
	if (!result.meta.changes)
		return fail(409, {
			message: 'This task is no longer open. Refresh the page to see current opportunities.'
		});
	return {
		projectId,
		taskId,
		message: 'You’re signed up! Open the project for details and updates.'
	};
};
