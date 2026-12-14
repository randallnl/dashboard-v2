import { listOpportunities, taskSignup } from '$lib/server/volunteer-tasks';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ platform, setHeaders, parent }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	return { opportunities: await listOpportunities(platform!.env.DB, (await parent()).member?.id) };
};

export const actions = { taskSignup };
