import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import {
	linkedPage,
	metaAccount,
	performanceReport,
	publicPage
} from '$lib/server/social/meta-performance';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform, url }) => {
	const env = platform?.env;
	requireProjectManager(await loadMemberContext({ session: locals.session, env }));
	const target = url.searchParams.get('target');
	if (!['instagram', 'facebook', 'page'].includes(target ?? ''))
		error(400, 'Choose Instagram or Facebook.');
	const instagram = await metaAccount(env!);
	const account = target === 'instagram' ? instagram : await linkedPage(instagram);
	return json(
		target === 'page'
			? publicPage(account)
			: await performanceReport(account, target === 'facebook'),
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
