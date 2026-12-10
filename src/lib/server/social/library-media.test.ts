import { expect, it, vi } from 'vitest';
import type { SocialLibraryAsset } from '$lib/types/domain';
import { postLibraryAsset } from './library-media';

const photo: SocialLibraryAsset = {
	id: 'drive:file',
	filename: 'Workshop.jpeg',
	objectKey: 'library/project-drive/file',
	contentType: 'image/jpeg',
	byteSize: 5,
	createdAt: '',
	createdByMemberId: '',
	credit: '',
	altText: '',
	tags: ['Workshop'],
	projectImage: { projectId: '123', fileId: 'file' }
};
it('copies a selected Drive image once for reuse across posts', async () => {
	const fetch = vi.fn(
		async () => new Response('photo', { headers: { 'content-type': 'image/jpeg' } })
	);
	const head = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ size: 5 });
	const put = vi.fn().mockResolvedValue({});
	const env = { FINANCE_DRIVE: { fetch }, SOCIAL_MEDIA_ASSETS: { head, put } } as unknown as Env;
	for (let i = 0; i < 2; i++)
		expect(await postLibraryAsset(env, photo)).toMatchObject({
			storage: 'r2',
			objectKey: photo.objectKey
		});
	expect(fetch).toHaveBeenCalledWith('https://finance-drive.internal/social-image/123/file');
	expect(put).toHaveBeenCalledTimes(1);
});
it('reuses the project source for Monday images', async () => {
	const url = 'https://example.com/photo.jpg';
	expect(await postLibraryAsset({} as Env, { ...photo, projectImage: { url } })).toMatchObject({
		storage: 'source',
		sourceUrl: url
	});
});
