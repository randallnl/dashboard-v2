import { listOpportunities } from '$lib/server/volunteer-tasks';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ platform, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	return { opportunities: await listOpportunities(platform!.env.DB) };
};
