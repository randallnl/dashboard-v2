export function projectPhotoPath(projectId: string, fileId: string) {
	return `/api/projects/images/${encodeURIComponent(projectId)}/${encodeURIComponent(fileId)}`;
}

export function canDisplayProjectPhoto(type: string) {
	return ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif'].includes(type);
}
