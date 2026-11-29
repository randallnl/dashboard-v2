import type { ProjectEventRecord } from '$lib/types/domain';
import { ShopifyEventPostRepository } from '$lib/server/db/shopify-event-post-repository';
import {
	publishShopifyEventPost,
	type ShopifyEventPostEnv
} from '$lib/server/shopify/event-posts';

function text(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function publicEventDetails(event: ProjectEventRecord): string {
	return JSON.stringify({
		title: event.title.trim(),
		dateValue: event.dateValue,
		endDateValue: event.endDateValue,
		location: event.location.trim(),
		description: text(event.record.description),
		registrationUrl: text(event.record.registrationUrl),
		posterUrl: text(event.record.posterUrl)
	});
}

export function publishedShopifyEventPostNeedsUpdate(
	previous: ProjectEventRecord | null,
	next: ProjectEventRecord
): boolean {
	return (
		next.source === 'project' &&
		previous?.source === 'project' &&
		publicEventDetails(previous) !== publicEventDetails(next)
	);
}

export async function refreshPublishedShopifyEventPost(input: {
	env: ShopifyEventPostEnv & Pick<Env, 'DB'>;
	previous: ProjectEventRecord | null;
	event: ProjectEventRecord;
}): Promise<boolean> {
	if (!publishedShopifyEventPostNeedsUpdate(input.previous, input.event)) return false;

	const posts = new ShopifyEventPostRepository(input.env.DB);
	const existing = await posts.findByProjectId(input.event.id);
	if (!existing) return false;

	const post = await publishShopifyEventPost({
		env: input.env,
		event: input.event,
		existing,
		memberId: existing.createdByMemberId
	});
	await posts.save(post);
	return true;
}
