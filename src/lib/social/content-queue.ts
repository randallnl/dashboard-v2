import type { SocialPost } from '$lib/types/domain';
import { instagramFormat } from './instagram-image';

export const stages = {
	overdue: 'Overdue',
	changes: 'Changes requested',
	review: 'Awaiting review',
	approved: 'Approved',
	scheduled: 'Scheduled',
	draft: 'Draft',
	published: 'Published'
};
export type Stage = keyof typeof stages;

export function queueStage(post: SocialPost, now: number): Stage {
	if (post.status === 'published') return 'published';
	if (post.status === 'scheduled') {
		return Date.parse(post.scheduledAt) <= now ? 'overdue' : 'scheduled';
	}
	// Reviews are newest first. A new submission starts a fresh review round.
	const decision = post.reviews.find((entry) => entry.action !== 'commented')?.action;
	if (post.status === 'review') return decision === 'approved' ? 'approved' : 'review';
	return decision === 'changes_requested' ? 'changes' : 'draft';
}

export function nextStep(post: SocialPost, stage: Stage) {
	if (stage === 'published') return 'View published details';
	if (stage === 'changes') return 'Revise using team feedback';
	if (stage === 'review') return 'Review the draft';
	const remaining = post.channels.filter((channel) => channel.status !== 'published');
	if (
		remaining.some((channel) => channel.platform === 'instagram') &&
		!post.assets.some(instagramFormat)
	)
		return 'Attach a JPG or PNG for Instagram';
	if (remaining.length < post.channels.length) return 'Finish remaining channels';
	if (stage === 'overdue') return 'Publish or reschedule';
	if (stage === 'approved') return 'Choose a publishing time';
	if (stage === 'scheduled') return 'Publish manually at the planned time';
	return 'Finish draft and request review';
}

export function contentQueue(posts: SocialPost[], now: number, search: string, platform: string) {
	const query = search.trim().toLowerCase();
	const order = Object.keys(stages);
	return posts
		.filter(
			(post) =>
				(!platform || post.channels.some((channel) => channel.platform === platform)) &&
				(!query ||
					[post.title, post.copy, ...post.channels.map((channel) => channel.copy)].some((value) =>
						value.toLowerCase().includes(query)
					))
		)
		.map((post) => {
			const stage = queueStage(post, now);
			return { post, stage, step: nextStep(post, stage) };
		})
		.sort(
			(a, b) =>
				order.indexOf(a.stage) - order.indexOf(b.stage) ||
				(a.stage === 'scheduled' || a.stage === 'overdue'
					? a.post.scheduledAt.localeCompare(b.post.scheduledAt)
					: b.post.updatedAt.localeCompare(a.post.updatedAt))
		);
}
