import type { SocialPostAsset } from '$lib/types/domain';

export function instagramFormat(asset: SocialPostAsset) {
	if (asset.storage !== 'r2') return null;
	const type = asset.contentType.split(';')[0].trim().toLowerCase();
	if (type === 'image/png') return 'png';
	if (type === 'image/jpeg') return 'jpeg';
	if (type && type !== 'application/octet-stream') return null;
	if (/\.png$/i.test(asset.filename)) return 'png';
	return /\.jpe?g$/i.test(asset.filename) ? 'jpeg' : null;
}

export async function prepareJpeg(url: string) {
	const source = await fetch(url);
	if (!source.ok) throw new Error('Could not load this visual for conversion.');
	const bitmap = await createImageBitmap(await source.blob());
	try {
		const canvas = document.createElement('canvas');
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		const context = canvas.getContext('2d');
		if (!context) throw new Error('Your browser could not prepare this visual.');
		context.fillStyle = '#ffffff';
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(bitmap, 0, 0);
		return await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(blob) =>
					blob?.type === 'image/jpeg'
						? resolve(blob)
						: reject(new Error('Could not create a JPG copy.')),
				'image/jpeg',
				0.92
			);
		});
	} finally {
		bitmap.close();
	}
}
