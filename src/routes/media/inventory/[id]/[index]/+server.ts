import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, platform, request }) => {
	if (!/^[\w-]+$/.test(params.id) || !/^\d+$/.test(params.index)) error(404);
	const image = await platform!.env.INVENTORY_IMAGES.get(`inventory/${params.id}/${params.index}`);
	const mime = image?.httpMetadata?.contentType;
	if (!image || !mime?.startsWith('image/')) error(404);

	const headers = {
		'content-type': mime,
		'content-security-policy': "sandbox; default-src 'none'",
		'cross-origin-resource-policy': 'same-origin',
		'cache-control': 'public, max-age=3600',
		etag: image.httpEtag
	};
	if (request.headers.get('if-none-match') === image.httpEtag)
		return new Response(null, { status: 304, headers });
	return new Response(image.body, { headers });
};
