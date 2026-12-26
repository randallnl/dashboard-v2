import { loadMemberContext, requireProjectManager } from '$lib/server/auth/member-context';
import { SocialPostRepository } from '$lib/server/db';
import { instagramFormat } from '$lib/social/instagram-image';
import { linkedPage, metaAccount, publishFacebook } from '$lib/server/social/meta-performance';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, platform, request }) => {
	const env = platform!.env;
	requireProjectManager(await loadMemberContext({ session: locals.session, env }));
	const body = (await request.json().catch(() => null)) as {
		pageId?: string;
		assetId?: string;
		caption?: string;
	} | null;
	if (!body?.pageId || typeof body.assetId !== 'string')
		error(400, 'Choose a Page and post format.');
	const repo = new SocialPostRepository(env.DB);
	const post = await repo.find(params.id);
	if (!post) error(404, 'Post not found.');
	const channel = post.channels.find((c) => c.platform === 'facebook');
	if (!channel?.copy.trim()) error(400, 'Save a Facebook caption first.');
	if (channel.status === 'published') error(409, 'Already posted to Facebook.');
	if (body.caption !== channel.copy) error(409, 'The caption changed. Refresh before publishing.');
	const page = await linkedPage(await metaAccount(env));
	if (body.pageId !== page.id)
		error(409, 'The connected Page changed. Review the destination again.');
	let photo: Blob | undefined;
	if (body.assetId) {
		const asset = post.assets.find((a) => a.id === body.assetId);
		const format = asset && instagramFormat(asset);
		if (!asset || !format) error(400, 'Select an attached JPG or PNG.');
		const object = await env.SOCIAL_MEDIA_ASSETS.get(asset.objectKey);
		if (!object) error(404, 'The selected image is unavailable.');
		photo = new Blob([await object.arrayBuffer()], { type: 'image/' + format });
	}
	const publishedUrl = await publishFacebook(page, channel.copy, photo);
	const updated = await repo.markChannelPublished({
		postId: post.id,
		platform: 'facebook',
		publishedAt: new Date().toISOString(),
		publishedUrl
	});
	if (!updated) error(409, 'Facebook accepted the post. Refresh before taking another action.');
	return json({ post: updated });
};
