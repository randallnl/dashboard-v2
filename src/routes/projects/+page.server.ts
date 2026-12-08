import { error } from '@sveltejs/kit';
import { ProjectEventRepository } from '$lib/server/db';
import type { PageServerLoad } from './$types';

const COMPLETED_PRIORITY_STATUSES = new Set([
	'complete',
	'completed',
	'completed project',
	'completed event'
]);

export const load: PageServerLoad = async ({ parent, platform }) => {
	const layout = await parent();
	if (!layout.session || !layout.member || !layout.viewerCapabilities) {
		error(401, 'Authentication required');
	}
	const manager = layout.capabilities?.canManageProjects && !layout.isViewingAs;
	const opportunities =
		!manager && platform?.env.DB
			? (
					await platform.env.DB.prepare(
						`SELECT id,title,date_value,location,status,json_extract(record_json,'$.description') AS description FROM project_event_records WHERE source='project' AND open_to_volunteers=1 ORDER BY date_value='',date_value,title`
					).all<{
						id: string;
						title: string;
						date_value: string;
						location: string;
						status: string;
						description: string | null;
					}>()
				).results
			: [];
	const records =
		manager && platform?.env.DB
			? await new ProjectEventRepository(platform.env.DB).list({
					source: 'project',
					includeAdminOnly: true
				})
			: [];
	const ongoingProjects = records.filter(
		(record) => record.status.trim().toLocaleLowerCase('en-US') === 'ongoing'
	);
	const highPriorityProjects = records.filter((record) => {
		const priority = record.record.priority;
		const status = record.status.trim().toLocaleLowerCase('en-US');
		return (
			typeof priority === 'string' &&
			['high', 'high priority'].includes(priority.trim().toLocaleLowerCase('en-US')) &&
			!COMPLETED_PRIORITY_STATUSES.has(status)
		);
	});

	return {
		member: layout.member,
		manager,
		opportunities,
		isViewingAs: layout.isViewingAs,
		capabilities: layout.capabilities,
		viewerCapabilities: layout.viewerCapabilities,
		projects: records,
		ongoingProjects,
		highPriorityProjects
	};
};
