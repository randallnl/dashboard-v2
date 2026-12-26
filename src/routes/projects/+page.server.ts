import { projectFacts } from '$lib/server/project-readiness';
import { newYorkDate } from '$lib/public/colab-updates';
import { memberProjects, assignedSubmissionGroups } from '$lib/server/project-access';
import { isCompletedProject } from '$lib/project-status';
import { listOpportunities, taskSignup } from '$lib/server/volunteer-tasks';
import { error } from '@sveltejs/kit';
import { ProjectEventRepository } from '$lib/server/db';
import type { PageServerLoad } from './$types';

import type { ProjectEventRecord } from '$lib/types/domain';

function dashboardRecord(project: ProjectEventRecord): ProjectEventRecord {
	const {
		communityLed,
		startAt,
		priority,
		goal,
		strategicGoal,
		category,
		posterUrl,
		selectedPosterFileId,
		registrationUrl,
		creationLog,
		description,
		tasks
	} = project.record;
	return {
		...project,
		record: {
			communityLed,
			startAt,
			priority,
			goal,
			strategicGoal,
			category,
			posterUrl,
			selectedPosterFileId,
			registrationUrl,
			creationLog,
			hasDescription: typeof description === 'string' && !!description.trim(),
			tasks: Array.isArray(tasks)
				? tasks
						.filter((t) => t?.dueDate && !t.completed)
						.map(({ title, dueDate }) => ({ title, dueDate }))
				: []
		}
	};
}

export const load: PageServerLoad = async ({ parent, platform }) => {
	const layout = await parent();
	if (!layout.session || !layout.member || !layout.viewerCapabilities) {
		error(401, 'Authentication required');
	}
	const manager = layout.capabilities?.canManageProjects && !layout.isViewingAs;
	const [opportunities, assignments] =
		!manager && platform?.env.DB
			? await Promise.all([
					listOpportunities(platform.env.DB, layout.member.id),
					memberProjects(platform.env.DB, layout.member)
				])
			: [[], []];
	const canManageSubmissions = !!layout.capabilities?.isAdmin && !layout.isViewingAs;
	const canViewSubmissions =
		!!layout.capabilities?.isAdmin ||
		!!(platform?.env.DB && (await assignedSubmissionGroups(platform.env.DB, layout.member)).length);
	const env = platform?.env;
	const [projects, facts] =
		manager && env?.DB
			? await Promise.all([
					new ProjectEventRepository(env.DB).list({
						includeAdminOnly: layout.capabilities?.isAdmin,
						includeManagedProjects: true
					}),
					projectFacts(
						env.DB,
						canManageSubmissions,
						env.SHOPIFY_EVENTS_BLOG_HANDLE || 'upcoming-events'
					).catch((cause) => {
						console.error('Could not load project readiness', cause);
						return null;
					})
				])
			: ([[], null] as const);
	const records = projects.map(dashboardRecord);
	const ongoingProjects = records.filter(
		(record) => record.status.trim().toLocaleLowerCase('en-US') === 'ongoing'
	);
	const highPriorityProjects = records.filter((record) => {
		const priority = record.record.priority;
		return (
			typeof priority === 'string' &&
			['high', 'high priority'].includes(priority.trim().toLocaleLowerCase('en-US')) &&
			!isCompletedProject(record.status)
		);
	});

	return {
		facts,
		today: newYorkDate(),
		now: Date.now(),
		store: manager
			? (platform?.env.SHOPIFY_STORE_DOMAIN || 'queerlective.myshopify.com')
					.replace(/^https?:\/\//, '')
					.split('.')[0]
			: '',
		member: layout.member,
		manager,
		canManageSubmissions,
		canViewSubmissions,
		opportunities,
		assignments,
		isViewingAs: layout.isViewingAs,
		capabilities: layout.capabilities,
		viewerCapabilities: layout.viewerCapabilities,
		projects: records,
		ongoingProjects,
		highPriorityProjects
	};
};

export const actions = { taskSignup };
