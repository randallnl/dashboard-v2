import { SocialPostRepository } from '$lib/server/db';
import { temporaryImageKey, verifyInstagramMediaUrl } from '$lib/server/social/instagram-publishing';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, platform, url }) => {
	const env = platform?.env;
	if (!params.assetId) error(400, 'Media ID is required.');
	const permitted = await verifyInstagramMediaUrl(
		env!,
		params.assetId,
		url.searchParams.get('expires'),
		url.searchParams.get('signature')
	);
	if (!permitted) error(403, 'This media link is invalid or has expired.');
	const temporary = temporaryImageKey(params.assetId);
	const asset = temporary ? null : await new SocialPostRepository(env!.DB).findAsset(params.assetId);
	const key = temporary ?? (asset?.storage === 'r2' && asset.objectKey);
	if (!key) error(404, 'Media file not found.');
	const object = await env!.SOCIAL_MEDIA_ASSETS.get(key);
	if (!object) error(404, 'Media file no longer exists.');
	const remainingSeconds = Math.max(
		0,
		Math.floor(Number(url.searchParams.get('expires')) - Date.now() / 1000)
	);
	return new Response(object.body, {
		headers: {
			'content-type': temporary ? 'image/jpeg' : object.httpMetadata?.contentType || asset?.contentType || 'application/octet-stream',
			'cache-control': `public, max-age=${remainingSeconds}`
		}
	});
};
