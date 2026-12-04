import { error, json } from '@sveltejs/kit';
import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { readInventory } from '$lib/server/inventory';
import { conditions, requestCategories } from '$lib/inventory';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { ActivityDirectory } from '$lib/server/monday/activity';
import type { RequestHandler } from './$types';

async function requests(env: Env) {
	const client = new MondayClient(await mondayToken(env.MONDAY_API_TOKEN));
	const [activities, links] = await Promise.all([
		new ActivityDirectory(client).list(Infinity),
		env.DB.prepare('SELECT activity_id,item_id FROM colab_request_links').all<{
			activity_id: string;
			item_id: string;
		}>()
	]);
	const overrides = new Map(links.results.map((row) => [row.activity_id, row.item_id]));
	return activities
		.filter((a) => requestCategories.includes(a.type))
		.map((a) => {
			const tag = a.description.match(/^\[Inventory ([\w-]+)\] [^\n]*\n/);
			return {
				id: a.id,
				type: a.type,
				date: a.submitDate,
				description: tag ? a.description.slice(tag[0].length) : a.description,
				itemId: overrides.get(a.id) ?? tag?.[1] ?? ''
			};
		});
}

export const GET: RequestHandler = async ({ locals, platform, url, setHeaders }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	setHeaders({ 'cache-control': 'private, no-store' });
	if (url.searchParams.has('requests')) {
		requireAdmin(context);
		requireWritableMemberView(context);
		return json(await requests(env));
	}
	const [catalog, rows] = await Promise.all([
		readInventory(env.INVENTORY_DB),
		env.DB.prepare('SELECT * FROM colab_item_conditions').all<{
			item_id: string;
			condition: string;
		}>()
	]);
	const byId = new Map(rows.results.map((row) => [row.item_id, row.condition]));
	return json(
		catalog.items.map((item) => ({ ...item, condition: byId.get(item.id) ?? conditions[0] }))
	);
};

export const POST: RequestHandler = async ({ locals, platform, request }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireAdmin(context);
	requireWritableMemberView(context);
	const data = await request.formData();
	const field = (key: string) => String(data.get(key) ?? '').trim();
	const id = field('id');
	const action = field('action');
	const item = await env.INVENTORY_DB.prepare(
		'SELECT quantity,source FROM inventory_items WHERE id=?'
	)
		.bind(id)
		.first<{ quantity: number | null; source: string }>();
	if (!item && (id || action !== 'link')) error(404, 'Inventory item no longer available.');
	if (action === 'link') {
		const activity = (await requests(env)).find((row) => row.id === field('request'));
		if (!activity) error(404, 'Request not found.');
		if (activity.itemId !== field('previous')) error(409, 'Link changed. Refresh before editing.');
		const linked = await env.DB.prepare(
			'INSERT INTO colab_request_links VALUES (?,?) ON CONFLICT(activity_id) DO UPDATE SET item_id=excluded.item_id WHERE item_id=?'
		)
			.bind(activity.id, id, activity.itemId)
			.run();
		if (!linked.meta.changes) error(409, 'Link changed. Refresh before editing.');
	} else if (action === 'condition') {
		const condition = field('condition');
		if (!conditions.includes(condition)) error(400, 'Choose a condition.');
		const result = await env.DB.prepare(
			'INSERT INTO colab_item_conditions VALUES (?,?) ON CONFLICT(item_id) DO UPDATE SET condition=excluded.condition WHERE condition=?'
		)
			.bind(id, condition, field('previous'))
			.run();
		if (!result.meta.changes) error(409, 'Condition changed. Refresh before editing.');
	} else if (action === 'quantity' && item) {
		const raw = field('quantity');
		if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
			error(400, 'Enter a nonnegative whole number.');
		const quantity = Number(raw);
		if (String(item.quantity ?? '') !== field('previous'))
			error(409, 'Quantity changed. Refresh before editing.');
		const updateCache = (value: number | null) =>
			env.INVENTORY_DB.prepare(
				'UPDATE inventory_items SET quantity=?,in_stock=? WHERE id=? AND quantity IS ?'
			)
				.bind(value, Number(value === null || value > 0), id, item.quantity)
				.run();
		const owner = crypto.randomUUID();
		const lock = await env.DB.prepare(
			'INSERT INTO colab_quantity_edits VALUES (?,?,unixepoch()+60) ON CONFLICT(item_id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE expires<=unixepoch()'
		)
			.bind(id, owner)
			.run();
		if (!lock.meta.changes)
			error(409, 'Another quantity update is in progress. Refresh before retrying.');
		try {
			if (item.source === 'monday') {
				const client = new MondayClient(await mondayToken(env.MONDAY_API_TOKEN));
				const { items } = await client.request<{
					items: { board: { id: string }; column_values: { text: string | null }[] }[];
				}>(
					'query ($id: ID!) { items(ids: [$id]) { board { id } column_values(ids:["numbers5"]) { text } } }',
					{ id }
				);
				const live = items[0];
				if (!live?.column_values.length) error(409, 'Monday quantity field unavailable.');
				const current = live.column_values[0].text?.trim();
				const value = current ? Number(current) : null;
				if (value !== null && !Number.isFinite(value)) error(409, 'Unrecognized Monday quantity.');
				if (value !== item.quantity && value !== quantity) {
					await updateCache(value);
					error(409, 'Quantity changed on Monday. Refresh before editing.');
				}
				if (value !== quantity) {
					const result = await client.request<{ change_simple_column_value: { id: string } }>(
						'mutation ($board:ID!, $id:ID!, $value:String!) { change_simple_column_value(board_id:$board,item_id:$id,column_id:"numbers5",value:$value){id} }',
						{ board: live.board.id, id, value: String(quantity) }
					);
					if (result.change_simple_column_value?.id !== id)
						error(502, 'Monday did not confirm the update.');
				}
			}
			const updated = await updateCache(quantity);
			if (!updated.meta.changes)
				error(409, 'The catalog changed during the update. Refresh and verify the quantity.');
		} finally {
			await env.DB.prepare('DELETE FROM colab_quantity_edits WHERE item_id=? AND owner=?')
				.bind(id, owner)
				.run();
		}
	} else error(400, 'Unknown inventory action.');
	return json({ saved: true });
};
