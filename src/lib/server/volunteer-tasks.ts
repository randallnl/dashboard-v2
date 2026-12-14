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
};

export async function listOpportunities(db: D1Database) {
	const rows = await db
		.prepare(
			`SELECT project_id, task_id, title, description, project_title, date_value, end_date_value, location, due_date
		 FROM open_volunteer_tasks
		 ORDER BY COALESCE(NULLIF(due_date,''),NULLIF(date_value,''),'9999'),project_title,title`
		)
		.all<Opportunity>();
	return rows.results;
}
