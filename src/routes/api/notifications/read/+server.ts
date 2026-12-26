import { mentionNotices } from '$lib/server/comment-mentions';
import { loadMemberContext, requireWritableMemberView } from '$lib/server/auth/member-context';
import { NotificationRepository } from '$lib/server/db';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, platform }) => {
	const context = await loadMemberContext({ session: locals.session, env: platform?.env });
	const env = platform!.env;
	const repository = new NotificationRepository(env.DB);
	const today = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'America/New_York',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date());
	const [readKeys, events, mentions] = await Promise.all([
		repository.listReadKeys(context.member.id),
		context.capabilities.isAdmin && !context.isViewingAs
			? repository.listEventCleanup(today, env.SHOPIFY_EVENTS_BLOG_HANDLE || 'upcoming-events')
			: [],
		context.isViewingAs ? [] : mentionNotices(env.DB, context.member.id)
	]);
	const cleanup = events.flatMap((event) => {
		const notices = [];
		if (event.onLinks)
			notices.push({
				id: `cleanup-links:${event.id}-${event.eventDate}`,
				kind: 'project',
				title: event.title,
				detail: 'Remove this past event from Queerlective Links.',
				href: `/items/project/${encodeURIComponent(event.id)}`,
				action: 'Open project'
			});
		const article = event.articleId?.match(/^gid:\/\/shopify\/Article\/(\d+)$/u);
		if (article)
			notices.push({
				id: `cleanup-blog:${event.id}-${event.eventDate}`,
				kind: 'project',
				title: event.title,
				detail: 'Move this article from Upcoming Events to Past Events.',
				href: `https://admin.shopify.com/store/${encodeURIComponent((env.SHOPIFY_STORE_DOMAIN || 'queerlective.myshopify.com').replace(/^https?:\/\//, '').split('.')[0])}/content/articles/${article[1]}`,
				action: 'Open Shopify article'
			});
		return notices;
	});
	return json(
		{ readKeys, cleanup, mentions },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const context = await loadMemberContext({ session: locals.session, env: platform?.env });
	requireWritableMemberView(context);
	const body = (await request.json().catch(() => null)) as { key?: unknown; keys?: unknown } | null;
	const keys = Array.isArray(body?.keys)
		? body.keys.filter((key): key is string => typeof key === 'string').map((key) => key.trim())
		: typeof body?.key === 'string'
			? [body.key.trim()]
			: [];
	const validKey =
		/^(?:vote(?::(?:community|equipment))?|shift|project|community|opportunity|mention|cleanup-links|cleanup-blog):[\w-]+$/u;
	if (keys.length === 0 || keys.length > 25 || keys.some((key) => !validKey.test(key))) {
		error(400, 'A valid notification is required.');
	}
	await new NotificationRepository(platform!.env.DB).markManyRead(context.member.id, keys);
	return json({ ok: true, keys }, { headers: { 'cache-control': 'private, no-store' } });
};
