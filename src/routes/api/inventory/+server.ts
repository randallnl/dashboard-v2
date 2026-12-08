import { issueSession, validSession, lifetime } from '$lib/server/inventory-session';
import { hashToken } from '$lib/server/security/tokens';
import { error, json } from '@sveltejs/kit';
import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { readInventory } from '$lib/server/inventory';
import {
	conditions,
	requestCategories,
	toolRequest,
	requestStatuses,
	type InventoryRequest
} from '$lib/inventory';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { ActivityDirectory } from '$lib/server/monday/activity';
import type { RequestHandler } from './$types';

async function requests(env: Env, includeRequests = true): Promise<InventoryRequest[]> {
	const client = new MondayClient(await mondayToken(env.MONDAY_API_TOKEN));
	const [activities, links] = await Promise.all([
		new ActivityDirectory(client).list(Infinity),
		env.DB.prepare('SELECT activity_id,item_id FROM colab_request_links').all<{
			activity_id: string;
			item_id: string;
		}>()
	]);
	const tracking = new Map<string, InventoryRequest['tracking']>();
	if (includeRequests) {
		const rows = await env.DB.prepare('SELECT * FROM colab_request_tracking').all<{
			activity_id: string;
			status: string;
			notes: string;
			version: number;
		}>();
		for (const row of rows.results)
			tracking.set(row.activity_id, {
				status: row.status,
				version: row.version,
				notes: JSON.parse(row.notes)
			});
	}
	const overrides = new Map(links.results.map((row) => [row.activity_id, row.item_id]));
	return activities
		.filter(
			(a) =>
				a.type === 'New Tool Announcement' ||
				(includeRequests && requestCategories.includes(a.type))
		)
		.sort(
			(a, b) =>
				b.submitDate.localeCompare(a.submitDate) ||
				b.id.localeCompare(a.id, 'en', { numeric: true })
		)
		.map((a) => {
			const tag = a.description.match(/^\[Inventory ([\w-]+)\] [^\n]*\n/);
			return {
				id: a.id,
				tracking:
					a.type === toolRequest
						? (tracking.get(a.id) ?? { status: 'Open', version: 0, notes: [] })
						: undefined,
				type: a.type,
				date: a.submitDate,
				description: tag ? a.description.slice(tag[0].length) : a.description,
				itemId: overrides.get(a.id) ?? tag?.[1] ?? ''
			};
		});
}

export const GET: RequestHandler = async ({ locals, platform, url, setHeaders }) => {
	const env = platform!.env;
	setHeaders({ 'cache-control': 'private, no-store' });
	if (url.search !== '?kiosk') {
		const context = await loadMemberContext({ session: locals.session, env });

		if (url.searchParams.has('announcements')) return json(await requests(env, false));
		if (url.searchParams.has('requests')) {
			requireAdmin(context);
			requireWritableMemberView(context);
			return json(await requests(env));
		}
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
	const kiosk = new URL(request.url).search === '?kiosk';
	let author = '';
	if (kiosk) {
		const code = env.INVENTORY_KIOSK_CODE;
		if (!code || code.length < 16 || locals.session?.viewedMemberId)
			error(403, 'Staff editing is unavailable.');
		if (request.headers.has('x-inventory-code')) {
			if ((await hashToken(request.headers.get('x-inventory-code')!)) !== (await hashToken(code)))
				error(403, 'Check the inventory staff code.');
			if ((await request.formData()).get('action') !== 'unlock')
				error(403, 'Unlock editing first.');
			return json(
				{ token: await issueSession(code), lifetime },
				{ headers: { 'cache-control': 'private, no-store' } }
			);
		}
		if (!(await validSession(code, request.headers.get('x-inventory-session') ?? '')))
			error(403, 'Unlock editing again.');
	} else {
		const context = await loadMemberContext({ session: locals.session, env });
		requireAdmin(context);
		requireWritableMemberView(context);
		author = context.viewer.preferredName;
	}
	const data = await request.formData();
	const field = (key: string) => String(data.get(key) ?? '').trim();
	const id = field('id');
	const action = field('action');
	if (kiosk && action !== 'details' && action !== 'condition') error(403, 'Item edits only.');
	if (action === 'track') {
		const status = field('status');
		const note = field('note');
		if (!requestStatuses.includes(status) || note.length > 4000)
			error(400, 'Choose a status and keep notes under 4,000 characters.');
		const row = (await requests(env)).find((r) => r.id === field('request'));
		if (!row?.tracking) error(404, 'Tool or materials request unavailable.');
		const previous = row.tracking;
		if (String(previous.version) !== field('version'))
			error(409, 'Request changed. Refresh before saving.');
		if (!note && previous.status === status) error(400, 'Add a note or choose another status.');
		const notes = [...previous.notes];
		if (note)
			notes.push({
				text: note,
				author,
				date: new Date().toISOString()
			});
		const tracking = { status, notes, version: previous.version + 1 };
		const result = await env.DB.prepare(
			'INSERT INTO colab_request_tracking (activity_id,status,notes,version) VALUES (?,?,?,?) ON CONFLICT(activity_id) DO UPDATE SET status=excluded.status,notes=excluded.notes,version=excluded.version WHERE version=?'
		)
			.bind(row.id, status, JSON.stringify(notes), tracking.version, previous.version)
			.run();
		if (!result.meta.changes) error(409, 'Request changed. Refresh before saving.');
		return json({ saved: true, tracking });
	}
	const item = await env.INVENTORY_DB.prepare(
		'SELECT name,location,description,quantity,source FROM inventory_items WHERE id=?'
	)
		.bind(id)
		.first<{
			name: string;
			location: string;
			description: string;
			quantity: number | null;
			source: string;
		}>();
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
	} else if ((action === 'quantity' || action === 'details') && item) {
		const keys = ['name', 'location', 'description', 'quantity'] as const;
		const before = {
			name: item.name,
			location: item.location,
			description: item.description,
			quantity: String(item.quantity ?? '')
		};
		const next = { ...before };
		for (const key of keys) {
			if (action === 'quantity' && key !== 'quantity') continue;
			const prior = action === 'quantity' ? 'previous' : 'previous-' + key;
			if (!data.has(key) || !data.has(prior)) error(400, 'Incomplete item details.');
			const normalize = (value: string) => value.replace(/\r\n/g, '\n').trim();
			if (normalize(field(prior)) !== normalize(before[key]))
				error(409, 'Item changed. Refresh before editing.');
			if (normalize(field(key)) !== normalize(before[key])) next[key] = normalize(field(key));
		}
		const changed = keys.filter((key) => next[key] !== before[key]);
		if (!changed.length) return json({ saved: true });
		if (
			!next.name ||
			next.name.length > 255 ||
			next.location.length > 255 ||
			next.description.length > 10000
		)
			error(400, 'Check the item name, location and description.');
		if (
			changed.includes('quantity') &&
			(!/^\d+$/.test(next.quantity) || !Number.isSafeInteger(Number(next.quantity)))
		)
			error(400, 'Enter a nonnegative whole number.');
		const updateCache = (values: typeof next) => {
			const quantity = values.quantity === '' ? null : Number(values.quantity);
			return env.INVENTORY_DB.prepare(
				'UPDATE inventory_items SET name=?,location=?,description=?,quantity=?,in_stock=? WHERE id=? AND name=? AND location=? AND description=? AND quantity IS ?'
			)
				.bind(
					values.name,
					values.location,
					values.description,
					quantity,
					Number(quantity === null || quantity > 0),
					id,
					item.name,
					item.location,
					item.description,
					item.quantity
				)
				.run();
		};
		const owner = crypto.randomUUID();
		const lock = await env.DB.prepare(
			'INSERT INTO colab_quantity_edits VALUES (?,?,unixepoch()+60) ON CONFLICT(item_id) DO UPDATE SET owner=excluded.owner,expires=excluded.expires WHERE expires<=unixepoch()'
		)
			.bind(id, owner)
			.run();
		if (!lock.meta.changes)
			error(409, 'Another item update is in progress. Refresh before retrying.');
		try {
			if (item.source === 'monday') {
				const client = new MondayClient(await mondayToken(env.MONDAY_API_TOKEN));
				const columns = {
					name: 'name',
					location: 'color_mknmv73s',
					description: 'long_text_mknpnjt9',
					quantity: 'numbers5'
				};
				const { items } = await client.request<{
					items: {
						name: string;
						board: { id: string };
						column_values: { id: string; text: string | null }[];
					}[];
				}>(
					'query ($id:ID!) {items(ids:[$id]) {name board{id} column_values(ids:["numbers5","color_mknmv73s","long_text_mknpnjt9"]){id text}}}',
					{ id }
				);
				const live = items[0];
				if (!live) error(409, 'Item unavailable on Monday.');
				const current = { ...before };
				const updates: Record<string, unknown> = {};
				for (const key of changed) {
					const column = live.column_values.find((c) => c.id === columns[key]);
					if (key !== 'name' && !column) error(409, 'Item field unavailable on Monday.');
					current[key] = (key === 'name' ? live.name : (column?.text ?? '')).trim();
					if (key === 'quantity' && current.quantity) {
						if (!Number.isFinite(Number(current.quantity)))
							error(409, 'Unrecognized Monday quantity.');
						current.quantity = String(Number(current.quantity));
					}
					if (current[key] === next[key]) continue;
					if (current[key] !== before[key]) {
						await updateCache(current);
						error(409, 'Item changed on Monday. Refresh before editing.');
					}
					updates[columns[key]] =
						key === 'location'
							? next.location
								? { label: next.location }
								: null
							: key === 'description'
								? { text: next.description }
								: next[key];
				}
				if (Object.keys(updates).length) {
					const result = await client.request<{ change_multiple_column_values: { id: string } }>(
						'mutation ($board:ID!, $id:ID!, $values:JSON!) {change_multiple_column_values(board_id:$board,item_id:$id,column_values:$values){id}}',
						{ board: live.board.id, id, values: JSON.stringify(updates) }
					);
					if (result.change_multiple_column_values?.id !== id)
						error(502, 'Monday did not confirm the update.');
				}
			}
			const updated = await updateCache(next);
			if (!updated.meta.changes)
				error(409, 'The catalog changed during the update. Refresh and verify the item.');
		} finally {
			await env.DB.prepare('DELETE FROM colab_quantity_edits WHERE item_id=? AND owner=?')
				.bind(id, owner)
				.run();
		}
	} else error(400, 'Unknown inventory action.');
	return json({ saved: true });
};
