import { syncOwnerAccess } from './owners';
import { CommentRepository, ProjectEventRepository } from '$lib/server/db';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { EventDirectory, type MondayItemUpdate } from '$lib/server/monday/events';
import { refreshPublishedShopifyEventPost } from '$lib/server/shopify/published-event-sync';
import type { ShopifyEventPostEnv } from '$lib/server/shopify/event-posts';
import type { ProjectEventRecord, ProjectEventSource } from '$lib/types/domain';

type Source = { list(): Promise<ProjectEventRecord[]> };
type Store = {
	upsert(event: ProjectEventRecord): Promise<void>;
	findById?(source: ProjectEventSource, id: string): Promise<ProjectEventRecord | null>;
};
type CommentStore = {
	upsertMondayUpdate(input: {
		updateId: string;
		source: ProjectEventSource;
		eventId: string;
		creatorId: string;
		creatorName: string;
		body: string;
		createdAt: string;
	}): Promise<boolean>;
};

function updatesFrom(record: Record<string, unknown>): MondayItemUpdate[] {
	const updates = record._mondayUpdates;
	if (!Array.isArray(updates)) return [];
	return updates.filter(
		(update): update is MondayItemUpdate =>
			typeof update === 'object' &&
			update !== null &&
			typeof update.id === 'string' &&
			typeof update.textBody === 'string' &&
			typeof update.createdAt === 'string' &&
			typeof update.creatorId === 'string' &&
			typeof update.creatorName === 'string'
	);
}

type AfterSync = (input: {
	previous: ProjectEventRecord | null;
	event: ProjectEventRecord;
}) => Promise<void>;

export async function syncEvents(
	source: Source,
	store: Store,
	comments?: CommentStore,
	afterSync?: AfterSync
) {
	const events = await source.list();
	let count = 0;
	let failed = 0;
	let commentCount = 0;
	for (const event of events) {
		try {
			const previous = store.findById ? await store.findById(event.source, event.id) : null;
			const sourceRecord = event.record ?? {};
			const updates = updatesFrom(sourceRecord);
			const record = { ...sourceRecord };
			if (previous?.record.selectedPosterFileId) {
				record.selectedPosterFileId = previous.record.selectedPosterFileId;
				record.posterUrl = previous.record.posterUrl;
			}
			delete record._mondayUpdates;
			delete record._ownerIds;
			await store.upsert({ ...event, record });
			if (comments) {
				for (const update of updates) {
					if (
						await comments.upsertMondayUpdate({
							updateId: update.id,
							source: event.source,
							eventId: event.id,
							creatorId: update.creatorId,
							creatorName: update.creatorName,
							body: update.textBody,
							createdAt: update.createdAt
						})
					) {
						commentCount += 1;
					}
				}
			}
			if (afterSync) {
				try {
					await afterSync({ previous, event: { ...event, record } });
				} catch (cause) {
					console.error(
						JSON.stringify({
							event: 'shopify_event_post_auto_update_failed',
							projectId: event.id,
							message: cause instanceof Error ? cause.message : 'Unknown error'
						})
					);
				}
			}
			count += 1;
		} catch (cause) {
			failed += 1;
			console.error(
				JSON.stringify({
					event: 'project_event_upsert_failed',
					source: event.source,
					itemId: event.id,
					message: cause instanceof Error ? cause.message : 'Unknown error'
				})
			);
		}
	}
	return {
		count,
		failed,
		comments: commentCount,
		syncedAt: events[0]?.syncedAt ?? new Date().toISOString()
	};
}

type ProjectSyncEnv = Pick<Env, 'DB' | 'MONDAY_API_TOKEN'> & ShopifyEventPostEnv;

function publishedPostSync(env: ProjectSyncEnv): AfterSync | undefined {
	if (!env.SHOPIFY_CLIENT_ID || !env.SHOPIFY_CLIENT_SECRET) return undefined;
	return async ({ previous, event }) => {
		await refreshPublishedShopifyEventPost({ env, previous, event });
	};
}

async function syncBoard(env: ProjectSyncEnv, projectsOnly: boolean) {
	const monday = new MondayClient(await mondayToken(env.MONDAY_API_TOKEN));
	const directory = new EventDirectory(monday);
	const events = projectsOnly ? await directory.listProjects() : await directory.list();
	await syncOwnerAccess(env.DB, monday, events);
	return syncEvents(
		{ list: async () => events },
		new ProjectEventRepository(env.DB),
		new CommentRepository(env.DB),
		publishedPostSync(env)
	);
}

export function syncEventsFromMonday(env: ProjectSyncEnv) {
	return syncBoard(env, false);
}
export function syncProjectEventsFromMonday(env: ProjectSyncEnv) {
	return syncBoard(env, true);
}

// A community webhook is not a complete project snapshot. It must never rebuild
// Monday owner permissions or trigger project publishing.
export async function syncCommunityEventsFromMonday(
	env: Pick<Env, 'DB' | 'MONDAY_API_TOKEN'>,
	itemId: string
) {
	const directory = new EventDirectory(new MondayClient(await mondayToken(env.MONDAY_API_TOKEN)));
	const projects = new ProjectEventRepository(env.DB);
	const events = await directory.communitySubmissions(itemId);
	// Match scheduled intake for new proposals. Still sync a cleared date on an existing event.
	if (
		itemId &&
		events.length &&
		!/^\d{4}-\d{2}-\d{2}$/u.test(events[0].dateValue) &&
		!(await projects.findById('community', itemId))
	) {
		return { count: 0, failed: 0, comments: 0, syncedAt: events[0].syncedAt };
	}
	return syncEvents({ list: async () => events }, projects, new CommentRepository(env.DB));
}
