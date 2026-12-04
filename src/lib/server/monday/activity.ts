import type { Activity } from '$lib/types/domain';
import { MondayClient } from './client';

export const ACTIVITY_BOARD_ID = '18408298018';

export const ACTIVITY_TYPES_COLUMN = 'dropdown_mm9q4f28';

const COLUMNS = {
	types: ACTIVITY_TYPES_COLUMN,
	feedback: 'long_texta8lzlxn7',
	type: 'single_selectis1ajb9',
	submitDate: 'date_mm2mqnq2',
	description: 'long_text3mhw34i5',
	person: 'text_mm34jrzj'
} as const;

type Column = { id: string; text: string | null; value: string | null };
type Item = { created_at?: string; id: string; name: string; column_values: Column[] };
type Page = { cursor: string | null; items: Item[] };

const INITIAL = `
	query ActivityBoard($boardId: ID!, $columnIds: [String!]!) {
		boards(ids: [$boardId]) {
			items_page(limit: 500) {
				cursor
				items { id name created_at column_values(ids: $columnIds) { id text value } }
			}
		}
	}
`;
const NEXT = `
	query ActivityBoardNext($cursor: String!, $columnIds: [String!]!) {
		next_items_page(cursor: $cursor, limit: 500) {
			cursor
			items { id name created_at column_values(ids: $columnIds) { id text value } }
		}
	}
`;

function columns(item: Item): Map<string, Column> {
	return new Map(item.column_values.map((column) => [column.id, column]));
}

function text(values: Map<string, Column>, id: string): string {
	return values.get(id)?.text?.trim() ?? '';
}

export function parseActivityMemberId(person: string): string {
	return person.match(/member\s*id\s*:\s*([A-Za-z0-9_-]+)/iu)?.[1] ?? '';
}

export function mapActivity(item: Item): Activity {
	const values = columns(item);
	const types = text(values, COLUMNS.types)
		.split(',')
		.map((label) => label.trim())
		.filter(Boolean);
	return {
		id: item.id,
		types,
		type: types.join(', ') || text(values, COLUMNS.type) || 'Activity',
		submitDate: text(values, COLUMNS.submitDate),
		description:
			text(values, COLUMNS.description) ||
			((types.length || text(values, COLUMNS.type) === 'New Tool Announcement') &&
				text(values, COLUMNS.feedback)) ||
			item.name,
		memberId: parseActivityMemberId(text(values, COLUMNS.person))
	};
}

export function summarizeActivity(activities: Activity[]): Array<{ type: string; count: number }> {
	const counts = new Map<string, number>();
	for (const activity of activities) {
		for (const type of activity.types?.length ? activity.types : [activity.type]) {
			counts.set(type, (counts.get(type) ?? 0) + 1);
		}
	}
	return [...counts.entries()]
		.map(([type, count]) => ({ type, count }))
		.sort((left, right) => right.count - left.count || left.type.localeCompare(right.type));
}

export class ActivityDirectory {
	constructor(private readonly monday: MondayClient) {}

	private async items(columnIds: string[]): Promise<Item[]> {
		const initial = await this.monday.request<{ boards: Array<{ items_page: Page }> }>(INITIAL, {
			boardId: ACTIVITY_BOARD_ID,
			columnIds
		});
		const first = initial.boards[0]?.items_page;
		if (!first) return [];
		const items = [...first.items];
		let cursor = first.cursor;
		while (cursor) {
			const page = await this.monday.request<{ next_items_page: Page }>(NEXT, {
				cursor,
				columnIds
			});
			items.push(...page.next_items_page.items);
			cursor = page.next_items_page.cursor;
		}
		return items;
	}

	async announcements() {
		const items = await this.items([
			COLUMNS.types,
			COLUMNS.type,
			COLUMNS.feedback,
			COLUMNS.submitDate
		]);
		return items
			.flatMap((item) => {
				const values = columns(item);
				const label = text(values, COLUMNS.types) || text(values, COLUMNS.type);
				const body = text(values, COLUMNS.feedback);
				if (!body || !['Member Announcement', 'New Tool Announcement'].includes(label)) return [];
				return [
					{
						id: item.id,
						label,
						body,
						date:
							text(values, COLUMNS.submitDate) ||
							(item.created_at
								? new Date(item.created_at).toLocaleDateString('en-CA', {
										timeZone: 'America/New_York'
									})
								: '')
					}
				];
			})
			.sort((a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id))
			.slice(0, 5)
			.map(({ label, body, date }) => ({ label, body, date }));
	}

	async list(limit = 2000): Promise<Activity[]> {
		return (await this.items(Object.values(COLUMNS)))
			.map(mapActivity)
			.sort((left, right) => right.submitDate.localeCompare(left.submitDate))
			.slice(0, limit);
	}

	async listForMember(memberId: string, limit = 50): Promise<Activity[]> {
		return (await this.list()).filter((activity) => activity.memberId === memberId).slice(0, limit);
	}
}
