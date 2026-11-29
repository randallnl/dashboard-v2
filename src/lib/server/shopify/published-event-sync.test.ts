import { describe, expect, it } from 'vitest';
import type { ProjectEventRecord } from '$lib/types/domain';
import { publishedShopifyEventPostNeedsUpdate } from './published-event-sync';

function project(overrides: Partial<ProjectEventRecord> = {}): ProjectEventRecord {
	return {
		id: 'project-1',
		source: 'project',
		title: 'Community craft night',
		dateValue: '2026-12-04',
		endDateValue: '',
		status: 'Working on it',
		location: 'Queerlective CoLab',
		owner: '',
		adminOnly: false,
		record: {
			description: 'Make art together.',
			registrationUrl: 'https://example.com/register',
			posterUrl: 'https://images.example.com/craft-night.jpg',
			tasks: []
		},
		syncedAt: '2026-11-20T18:00:00.000Z',
		...overrides
	};
}

describe('publishedShopifyEventPostNeedsUpdate', () => {
	it('refreshes only when a public event detail changes', () => {
		const previous = project();

		expect(
			publishedShopifyEventPostNeedsUpdate(previous, {
				...previous,
				record: { ...previous.record, description: 'Make art together at CoLab.' }
			})
		).toBe(true);
		expect(
			publishedShopifyEventPostNeedsUpdate(previous, {
				...previous,
				record: { ...previous.record, tasks: [{ id: 'task-1', title: 'Set up chairs' }] }
			})
		).toBe(false);
	});

	it('does not publish projects that do not yet have a prior record or are not projects', () => {
		const event = project();
		expect(publishedShopifyEventPostNeedsUpdate(null, event)).toBe(false);
		expect(
			publishedShopifyEventPostNeedsUpdate(event, { ...event, source: 'community' })
		).toBe(false);
	});
});
