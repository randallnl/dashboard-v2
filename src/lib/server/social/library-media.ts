import type { SocialLibraryAsset } from '$lib/types/domain';
import { error } from '@sveltejs/kit';

export async function driveLibraryImage(env: Env, image: { projectId: string; fileId: string }) {
	const path = [image.projectId, image.fileId].map(encodeURIComponent).join('/');
	const response = await env.FINANCE_DRIVE.fetch(
		'https://finance-drive.internal/social-image/' + path
	);
	if (!response.ok || !response.body) error(502, 'The project image could not be read from Drive.');
	return response;
}

export async function postLibraryAsset(env: Env, asset: SocialLibraryAsset) {
	const image = asset.projectImage;
	if (image && 'url' in image)
		return {
			storage: 'source' as const,
			sourceUrl: image.url,
			objectKey: '',
			filename: asset.filename,
			contentType: asset.contentType,
			byteSize: asset.byteSize
		};
	if (image && !(await env.SOCIAL_MEDIA_ASSETS.head(asset.objectKey))) {
		const response = await driveLibraryImage(env, image);
		await env.SOCIAL_MEDIA_ASSETS.put(asset.objectKey, response.body, {
			httpMetadata: {
				contentType: response.headers.get('content-type') || 'application/octet-stream'
			}
		});
	}
	return {
		storage: 'r2' as const,
		objectKey: asset.objectKey,
		sourceUrl: '',
		filename: asset.filename,
		contentType: asset.contentType,
		byteSize: asset.byteSize
	};
}
