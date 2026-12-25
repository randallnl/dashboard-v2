import { error } from '@sveltejs/kit';
import {
	submissionUrl,
	type SubmissionGroup,
	type Decision,
	type Submission,
	type SubmissionDetail
} from '$lib/submissions';
import type { MondayClient } from './client';

const board = '18392355100';
const fields = {
	status: 'status',
	pronouns: 'short_text_mkn8x6sw',
	additional: 'long_text_mkn8fwzg',
	samples: 'upload_file_mkn8rpgw',
	bio: 'short_text_mkn8z16s',
	table: 'single_selecteoo7dle',
	access: 'short_text54k5g8u3',
	identity: 'short_textb3lrui0z',
	promo: 'file6qsxhl0v',
	website: 'short_textiy7oh4of',
	social: 'short_textq9a5ek6d',
	adult: 'single_selecthzmr5fw'
} as const;

type Column = {
	id: string;
	text: string | null;
	files?: {
		name?: string;
		url?: string;
		is_image?: boolean;
		asset?: { public_url?: string; url_thumbnail?: string; file_extension?: string };
	}[];
};
type Item = {
	id: string;
	name: string;
	board: { id: string };
	group: { id: string } | null;
	column_values: Column[];
};
type Page = { cursor: string | null; items: Item[] };
type Settings = { labels?: (Decision & { is_deactivated?: boolean })[] };
type Board = { groups: SubmissionGroup[]; columns: { id: string; settings: Settings }[] };
const itemSummary = 'id name board { id } group { id } column_values(ids:["status"]){id text}';
const boardColumns = 'columns(ids:["status"]){ id settings }';

function labels(columns: Board['columns']): Decision[] {
	const choices = columns.find((c) => c.id === 'status')?.settings?.labels;
	if (!Array.isArray(choices)) return [];
	return choices
		.filter((l) => Number.isInteger(l.id) && l.label?.trim() && !l.is_deactivated)
		.map(({ id, label }) => ({ id, label }));
}
function summary(item: Item): Submission {
	return {
		id: item.id,
		name: item.name,
		status: item.column_values.find((c) => c.id === 'status')?.text?.trim() || ''
	};
}
function detail(item: Item): SubmissionDetail {
	const columns = new Map(item.column_values.map((c) => [c.id, c]));
	const text = (key: keyof typeof fields) => columns.get(fields[key])?.text?.trim() || '';
	const files = (key: 'samples' | 'promo') =>
		(columns.get(fields[key])?.files ?? [])
			.map((file) => ({
				name: file.name || 'Open file',
				url: submissionUrl(file.asset?.public_url || file.url || file.asset?.url_thumbnail || ''),
				image:
					!!file.asset &&
					(!!file.is_image || /^(jpe?g|webp|png|gif|avif)$/i.test(file.asset.file_extension ?? ''))
			}))
			.filter((f) => f.url);
	return {
		...summary(item),
		pronouns: text('pronouns'),
		additional: text('additional'),
		bio: text('bio'),
		table: text('table'),
		access: text('access'),
		identity: text('identity'),
		website: text('website'),
		social: text('social'),
		adult: text('adult'),
		samples: files('samples'),
		promo: files('promo'),
		mondayUrl: `https://queerlective.monday.com/boards/${board}/pulses/${item.id}`
	};
}

export class SubmissionDirectory {
	constructor(private monday: Pick<MondayClient, 'request'>) {}
	async groups() {
		const result = await this.monday.request<{ boards: Board[] }>(
			`query SubmissionGroups($board:ID!){boards(ids:[$board]){groups{id title} ${boardColumns}}}`,
			{ board }
		);
		const data = result.boards[0];
		if (!data)
			error(502, 'The dashboard cannot read the submissions board. Check Monday board access.');
		return { groups: data.groups, decisions: labels(data.columns) };
	}
	async list(group: string) {
		const result = await this.monday.request<{ boards: { groups: { items_page: Page }[] }[] }>(
			`query Submissions($board:ID!,$group:String!){
 boards(ids:[$board]){groups(ids:[$group]){items_page(limit:500){cursor items{${itemSummary}}}}}}`,
			{ board, group }
		);
		const first = result.boards[0]?.groups[0]?.items_page;
		if (!first) error(404, 'This submission group is unavailable. Reload the board.');
		let page = first;
		const items = new Map<string, Submission>();
		while (true) {
			for (const item of page.items)
				if (item.board.id === board && item.group?.id === group) items.set(item.id, summary(item));
			if (!page.cursor) break;
			const next = await this.monday.request<{ next_items_page: Page }>(
				`query MoreSubmissions($cursor:String!){next_items_page(cursor:$cursor,limit:500){cursor items{${itemSummary}}}}`,
				{ cursor: page.cursor }
			);
			page = next.next_items_page;
		}
		return [...items.values()];
	}
	async read(group: string, id: string) {
		const result = await this.monday.request<{ items: Item[] }>(
			`query ReviewSubmission($item:ID!,$columns:[String!]!){
 items(ids:[$item]){id name board{id} group{id} column_values(ids:$columns){id text
 ... on FileValue{files{
 ... on FileAssetValue{name is_image asset{public_url url_thumbnail file_extension}}
 ... on FileLinkValue{name url}
 ... on FileDocValue{url}
 }}}}}`,
			{ item: id, columns: Object.values(fields) }
		);
		const item = result.items[0];
		if (!item || item.id !== id || item.board.id !== board || item.group?.id !== group)
			error(404, 'Submission unavailable or moved to another group.');
		return detail(item);
	}
	async decide(item: Submission, expected: string, labelId: number, label: string) {
		if (item.status !== expected)
			error(409, 'Another reviewer changed this status. Refresh before saving.');
		const { decisions } = await this.groups();
		const choice = decisions.find((c) => c.id === labelId && c.label === label);
		if (!choice || choice.label.trim() === expected)
			error(409, 'Choose a different, current Monday status. Refresh if labels have changed.');
		const result = await this.monday.request<{
			change_multiple_column_values: { id: string; column_values: Column[] };
		}>(
			`mutation DecideSubmission($board:ID!,$item:ID!,$values:JSON!){
 change_multiple_column_values(board_id:$board,item_id:$item,column_values:$values){id column_values(ids:["status"]){id text}}}`,
			{ board, item: item.id, values: JSON.stringify({ status: { index: choice.id } }) }
		);
		const saved = result.change_multiple_column_values;
		if (
			saved?.id !== item.id ||
			saved.column_values.find((c) => c.id === 'status')?.text?.trim() !== choice.label.trim()
		)
			error(502, 'Could not confirm the new status. Refresh to check Monday before retrying.');
		return choice.label.trim();
	}
}
