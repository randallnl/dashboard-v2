import { projectFacts } from '$lib/server/project-readiness';
import { newYorkDate } from '$lib/public/colab-updates';
import { memberProjects, assignedSubmissionGroups } from '$lib/server/project-access';
import { isCompletedProject } from '$lib/project-status';
import { listOpportunities, taskSignup } from '$lib/server/volunteer-tasks';
import { error } from '@sveltejs/kit';
import { ProjectEventRepository } from '$lib/server/db';
import type { PageServerLoad } from './$types';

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
	const records =
		manager && platform?.env.DB
			? await new ProjectEventRepository(platform.env.DB).list({
					includeAdminOnly: layout.capabilities?.isAdmin,
					includeManagedProjects: true
				})
			: [];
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
		facts:
			manager && platform?.env.DB
				? await projectFacts(
						platform.env.DB,
						canManageSubmissions,
						platform.env.SHOPIFY_EVENTS_BLOG_HANDLE || 'upcoming-events'
					)
				: {},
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
