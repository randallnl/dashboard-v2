import type { SocialLibraryAsset } from '$lib/types/domain';
import { hashToken } from '$lib/server/security/tokens';
import type { Database } from './types';

type SocialLibraryAssetRow = {
	id: string;
	object_key: string;
	filename: string;
	content_type: string;
	byte_size: number;
	alt_text: string;
	tags_json: string;
	credit: string;
	created_by_member_id: string;
	created_at: string;
};

export type NewSocialLibraryAsset = Omit<SocialLibraryAsset, 'createdAt'>;

function tags(value: string): string[] {
	try {
		const parsed = JSON.parse(value) as unknown;
		return Array.isArray(parsed)
			? parsed.filter((tag): tag is string => typeof tag === 'string').slice(0, 20)
			: [];
	} catch {
		return [];
	}
}

function mapAsset(row: SocialLibraryAssetRow): SocialLibraryAsset {
	return {
		id: row.id,
		objectKey: row.object_key,
		filename: row.filename,
		contentType: row.content_type,
		byteSize: row.byte_size,
		altText: row.alt_text,
		tags: tags(row.tags_json),
		credit: row.credit,
		createdByMemberId: row.created_by_member_id,
		createdAt: row.created_at
	};
}

export class SocialAssetLibraryRepository {
	constructor(private readonly db: Database) {}

	private async projectAssets(ids?: string[]): Promise<SocialLibraryAsset[]> {
		const driveIds = ids?.filter((id) => id.startsWith('drive:')).map((id) => id.slice(6));
		const mondayIds = ids?.filter((id) => id.startsWith('monday:')).map((id) => id.split(':')[1]);
		const filter = (column: string, values?: string[]) =>
			values ? ` AND ${column} IN (${values.map(() => '?').join(',')})` : '';
		const drive =
			!driveIds || driveIds.length
				? this.db
						.prepare(
							`
			SELECT f.id,f.project_id,f.name,f.mime_type,f.byte_size,f.uploaded_at,p.title
			FROM project_drive_files f JOIN project_event_records p ON p.source=f.source AND p.id=f.project_id
			WHERE f.source='project' AND lower(f.mime_type) LIKE 'image/%'` + filter('f.id', driveIds)
						)
						.bind(...(driveIds ?? []))
						.all<{
							id: string;
							project_id: string;
							name: string;
							mime_type: string;
							byte_size: number;
							uploaded_at: string;
							title: string;
						}>()
				: { results: [] };
		const monday =
			!mondayIds || mondayIds.length
				? this.db
						.prepare(
							`
			SELECT p.id,p.title,p.synced_at,a.value AS attachment FROM project_event_records p
			JOIN json_each(p.record_json,'$.attachments') a
			WHERE p.source='project' AND json_extract(a.value,'$.isImage')=1` + filter('p.id', mondayIds)
						)
						.bind(...(mondayIds ?? []))
						.all<{ id: string; title: string; synced_at: string; attachment: string }>()
				: { results: [] };
		const [files, attachments] = await Promise.all([drive, monday]);
		const assets: SocialLibraryAsset[] = files.results.map((file) => ({
			id: 'drive:' + file.id,
			objectKey: 'library/project-drive/' + file.id,
			projectImage: { projectId: file.project_id, fileId: file.id },
			filename: file.name,
			contentType: file.mime_type,
			byteSize: file.byte_size,
			createdAt: file.uploaded_at,
			tags: [file.title],
			altText: '',
			credit: '',
			createdByMemberId: ''
		}));
		const seen = new Set<string>();
		for (const row of attachments.results) {
			const file = JSON.parse(row.attachment) as { url: string; name: string };
			if (!/^https?:\/\//i.test(file.url)) continue;
			const id =
				'monday:' + row.id + ':' + (await hashToken(file.url.split('?')[0] + '\n' + file.name));
			if (seen.has(id) || (ids && !ids.includes(id))) continue;
			seen.add(id);
			assets.push({
				id,
				objectKey: '',
				projectImage: { url: file.url },
				filename: file.name,
				contentType: '',
				byteSize: 0,
				createdAt: row.synced_at,
				tags: [row.title],
				altText: '',
				credit: '',
				createdByMemberId: ''
			});
		}
		return assets;
	}

	async list(): Promise<SocialLibraryAsset[]> {
		const [result, projects] = await Promise.all([
			this.db.prepare('SELECT * FROM social_library_assets').all<SocialLibraryAssetRow>(),
			this.projectAssets()
		]);
		return [...result.results.map(mapAsset), ...projects].sort(
			(a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
		);
	}

	async find(id: string): Promise<SocialLibraryAsset | null> {
		return (await this.findMany([id]))[0] ?? null;
	}

	async findMany(ids: string[]): Promise<SocialLibraryAsset[]> {
		const uniqueIds = [...new Set(ids)].slice(0, 30);
		if (!uniqueIds.length) return [];
		const local = uniqueIds.filter((id) => !id.startsWith('drive:') && !id.startsWith('monday:'));
		const native = local.length
			? this.db
					.prepare(
						`SELECT * FROM social_library_assets WHERE id IN (${local.map(() => '?').join(',')})`
					)
					.bind(...local)
					.all<SocialLibraryAssetRow>()
			: { results: [] };
		const [result, projects] = await Promise.all([native, this.projectAssets(uniqueIds)]);
		const byId = new Map(
			[...result.results.map(mapAsset), ...projects].map((asset) => [asset.id, asset])
		);
		return uniqueIds.flatMap((id) => byId.get(id) ?? []);
	}

	async create(asset: NewSocialLibraryAsset, now: string): Promise<SocialLibraryAsset> {
		await this.db
			.prepare(
				`INSERT INTO social_library_assets (
					id, object_key, filename, content_type, byte_size, alt_text, tags_json, credit,
					created_by_member_id, created_at
				) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
			)
			.bind(
				asset.id,
				asset.objectKey,
				asset.filename,
				asset.contentType,
				asset.byteSize,
				asset.altText,
				JSON.stringify(asset.tags),
				asset.credit,
				asset.createdByMemberId,
				now
			)
			.run();
		return (await this.find(asset.id))!;
	}
}
