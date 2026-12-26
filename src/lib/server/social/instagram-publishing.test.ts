import { describe, expect, it, vi } from 'vitest';
import type { SocialPostAsset } from '$lib/types/domain';
import {
	createInstagramMediaUrl,
	temporaryImageKey,
	withInstagramImage,
	isInstagramPublishableImage,
	verifyInstagramMediaUrl
} from './instagram-publishing';
import type { InstagramConnectionEnv } from './instagram-connection';

const now = Date.UTC(2026, 10, 16, 18, 0, 0);

function publishingEnv(): InstagramConnectionEnv {
	return {
		DB: {} as D1Database,
		DASHBOARD_URL: 'https://dashboard.queerlective.com',
		SOCIAL_TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
	};
}

function asset(overrides: Partial<SocialPostAsset> = {}): SocialPostAsset {
	return {
		id: 'asset-1',
		postId: 'post-1',
		storage: 'r2',
		objectKey: 'social/post-1/asset-1.jpg',
		sourceUrl: '',
		filename: 'event-photo.jpg',
		contentType: 'image/jpeg',
		byteSize: 1000,
		createdAt: '2026-11-16T18:00:00.000Z',
		...overrides
	};
}

describe('Instagram publishing media access', () => {
	it('creates a short-lived, tamper-resistant URL for Meta to fetch a post asset', async () => {
		const url = new URL(await createInstagramMediaUrl(publishingEnv(), 'asset-1', now));
		expect(url.origin + url.pathname).toBe(
			'https://dashboard.queerlective.com/api/social/instagram/media/asset-1'
		);
		expect(
			await verifyInstagramMediaUrl(
				publishingEnv(),
				'asset-1',
				url.searchParams.get('expires'),
				url.searchParams.get('signature'),
				now
			)
		).toBe(true);
		expect(
			await verifyInstagramMediaUrl(
				publishingEnv(),
				'other-asset',
				url.searchParams.get('expires'),
				url.searchParams.get('signature'),
				now
			)
		).toBe(false);
	});

	const png = asset({ contentType: 'image/png', filename: 'art.png' });
	const jpeg = new File([new Uint8Array([255, 216, 255, 217])], 'converted.jpg', {
		type: 'image/jpeg'
	});
	function bucket() {
		return { put: vi.fn().mockResolvedValue({}), delete: vi.fn().mockResolvedValue(undefined) };
	}

	it('allows attached JPGs and PNGs, including uppercase extensions without metadata', () => {
		expect(isInstagramPublishableImage(asset())).toBe(true);
		expect(isInstagramPublishableImage(png)).toBe(true);
		expect(isInstagramPublishableImage(asset({ contentType: '', filename: 'POSTER.PNG' }))).toBe(
			true
		);
		expect(
			isInstagramPublishableImage(asset({ contentType: 'video/mp4', filename: 'art.png' }))
		).toBe(false);
		expect(isInstagramPublishableImage(asset({ storage: 'source' }))).toBe(false);
	});

	it('keeps JPGs on the original media path', async () => {
		const storage = bucket();
		expect(await withInstagramImage(storage, asset(), null, async (id) => id)).toBe('asset-1');
		expect(storage.put).not.toHaveBeenCalled();
		expect(storage.delete).not.toHaveBeenCalled();
	});

	it.each([true, false])(
		'removes the temporary copy after publishing (success: %s)',
		async (success) => {
			const storage = bucket();
			const result = withInstagramImage(storage, png, jpeg, async (id) => {
				expect(temporaryImageKey(id)).toMatch(/^social\/instagram-temp\/converted-/);
				expect(storage.put).toHaveBeenCalledWith(temporaryImageKey(id), expect.anything(), {
					httpMetadata: { contentType: 'image/jpeg' }
				});
				expect(storage.delete).not.toHaveBeenCalled();
				if (!success) throw new Error('Rejected');
				return 'published';
			});
			if (success) await expect(result).resolves.toBe('published');
			else await expect(result).rejects.toThrow('Rejected');
			expect(storage.delete).toHaveBeenCalledWith(storage.put.mock.calls[0][0]);
		}
	);

	it('does not send the original PNG if conversion fails', async () => {
		const publish = vi.fn();
		await expect(withInstagramImage(bucket(), png, null, publish)).rejects.toThrow('PNG');
		expect(publish).not.toHaveBeenCalled();
	});
});
