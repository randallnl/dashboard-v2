import { describe, expect, it } from 'vitest';
import type { SocialPost, SocialPostReviewAction, SocialPostStatus } from '$lib/types/domain';
import { contentQueue, queueStage } from './content-queue';

const now = Date.parse('2027-01-10T12:00:00Z');
function post(status: SocialPostStatus, actions: SocialPostReviewAction[] = []): SocialPost {
	return {
		id: status,
		title: 'Workshop',
		copy: 'Join us',
		status,
		scheduledAt: '2027-01-10T11:00:00Z',
		publishedAt: '',
		publishedUrl: '',
		createdAt: '',
		updatedAt: '',
		createdByMemberId: '',
		projectSource: '',
		projectId: '',
		assets: [],
		channels: [
			{
				platform: 'instagram',
				copy: 'Gallery opening',
				status,
				scheduledAt: '',
				publishedAt: '',
				publishedUrl: ''
			}
		],
		reviews: actions.map((action, index) => ({
			action,
			id: String(index),
			postId: status,
			note: '',
			memberId: '',
			memberName: '',
			createdAt: ''
		}))
	};
}
describe('social content queue', () => {
	it('resets stale decisions on resubmission and ignores comments', () => {
		expect(queueStage(post('review', ['commented', 'submitted', 'approved']), now)).toBe('review');
		expect(queueStage(post('review', ['commented', 'approved', 'submitted']), now)).toBe(
			'approved'
		);
		expect(queueStage(post('draft', ['commented', 'changes_requested']), now)).toBe('changes');
	});
	it('prioritizes due posts and never flags published posts as overdue', () => {
		const future = { ...post('scheduled'), scheduledAt: '2027-01-11T12:00:00Z' };
		const queue = contentQueue(
			[post('published'), future, post('review'), post('scheduled')],
			now,
			'',
			''
		);
		expect(queue.map((item) => item.stage)).toEqual([
			'overdue',
			'review',
			'scheduled',
			'published'
		]);
		expect(queue[0].step).toContain('PNG');
	});
	it('searches platform captions and filters by channel', () => {
		expect(contentQueue([post('draft')], now, ' GALLERY ', 'instagram')).toHaveLength(1);
		expect(contentQueue([post('draft')], now, 'Workshop', 'facebook')).toHaveLength(0);
	});
	it('does not prompt for an Instagram visual after that channel has published', () => {
		const partial = post('scheduled');
		partial.channels.push({ ...partial.channels[0], platform: 'facebook' });
		partial.channels[0].status = 'published';
		expect(contentQueue([partial], now, '', '')[0].step).toBe('Finish remaining channels');
	});
});
