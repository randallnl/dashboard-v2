import { abbreviatedName } from '$lib/activity-name';
import { requestCategories, type InventoryChoice } from '$lib/inventory';
import { fail } from '@sveltejs/kit';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { MemberDirectory } from '$lib/server/monday/members';
import { ProjectActivityRepository, ProjectEventRepository } from '$lib/server/db';
import {
	ActivityDirectory,
	ACTIVITY_BOARD_ID,
	ACTIVITY_TYPES_COLUMN
} from '$lib/server/monday/activity';
import type { Actions, PageServerLoad } from './$types';

const memberships = [
	'General Membership(Retail + CoLab)',
	'Key Holder',
	'CoLab Only Membership',
	'Admin',
	'Volunteer'
];
const activities = [
	'Hosting',
	'Cleaned Tables',
	'Took Out Trash',
	'Mopped/Sweeped',
	'Organized(Specify below)',
	'Reset Entry Table',
	'Other'
];
const feedbackTypes = [
	'Member Announcement',
	'New Tool Announcement',
	'Opportunities',
	...requestCategories
];

async function directory(client: MondayClient) {
	const members = await new MemberDirectory(client).list();
	return members
		.filter((m) => memberships.includes(m.membershipType))
		.map((m) => ({ id: m.id, label: abbreviatedName(m.preferredName) }))
		.sort((a, b) => a.label.localeCompare(b.label));
}

export const load: PageServerLoad = async ({ platform, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });
	const inventory =
		(await platform?.env.INVENTORY_DB?.prepare(
			'SELECT id,name,location FROM inventory_items ORDER BY name COLLATE NOCASE'
		)
			.all<InventoryChoice>()
			.then((result) => result.results)
			.catch(() => [])) ?? [];
	const db = platform?.env.DB;
	const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
	const events = db
		? new ProjectEventRepository(db)
				.list({ fromDate: today, includeAdminOnly: false })
				.then((records) =>
					records
						.filter((r) =>
							[r.location, r.title, r.record.description].some(
								(v) => typeof v === 'string' && /colab/i.test(v)
							)
						)
						.slice(0, 5)
						.map((r) => ({ date: r.dateValue, title: r.title, location: r.location }))
				)
				.catch(() => null)
		: null;
	const recentActivity = db ? new ProjectActivityRepository(db).listCoLabRecent(6).catch(() => null) : null;
	const common = { inventory, activities, feedbackTypes, events, recentActivity };
	try {
		const client = new MondayClient(await mondayToken(platform!.env.MONDAY_API_TOKEN));
		const announcements = new ActivityDirectory(client).announcements().catch(() => null);
		return { ...common, announcements, members: await directory(client).catch(() => []) };
	} catch {
		return { ...common, announcements: null, members: [] };
	}
};

export const actions: Actions = {
	default: async ({ request, platform }) => {
		const data = await request.formData();
		const field = (key: string) => String(data.get(key) ?? '').trim();
		const mode = field('mode');
		const guest = mode === 'guest';
		const memberId = guest ? '' : field('memberId');
		const email = guest ? field('email') : '';
		const selected = data.getAll('activity').map(String);
		if (mode === 'feedback' && (selected.length !== 1 || !feedbackTypes.includes(selected[0])))
			return fail(400, { message: 'Choose one feedback or request category.' });
		if (mode === 'member' && selected.some((label) => !activities.includes(label)))
			return fail(400, { message: 'Choose activities from the list.' });
		const labels = selected.length ? [...new Set(selected)] : ['Check In'];
		const notes = field('notes');
		let name = guest ? field('name') : 'Not Listed';
		if (
			!['member', 'guest', 'feedback'].includes(mode) ||
			!name ||
			name.length > 120 ||
			notes.length > 4000 ||
			(mode === 'feedback' && !notes) ||
			(guest ? email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) : !memberId)
		)
			return fail(400, { message: 'Check the required fields and try again.' });

		try {
			const client = new MondayClient(await mondayToken(platform!.env.MONDAY_API_TOKEN));
			const listed = !guest && memberId !== 'Not Listed';
			if (listed) {
				const member = (await directory(client)).find((m) => m.id === memberId);
				if (!member) return fail(400, { message: 'Choose a listed member or “I am not listed”.' });
				name = member.label;
			}
			let feedback = mode === 'feedback' ? notes : '';
			if (field('id')) {
				if (mode !== 'feedback' || !requestCategories.includes(labels[0]))
					return fail(400, { message: 'Choose a request category.' });
				const item = await platform!.env.INVENTORY_DB.prepare(
					'SELECT id,name FROM inventory_items WHERE id=?'
				)
					.bind(field('id'))
					.first<InventoryChoice>();
				if (!item)
					return fail(400, { message: 'Choose an available item or clear the selection.' });
				feedback = `[Inventory ${item.id}] ${item.name.replace(/\s+/g, ' ')}\n${notes}`;
			}
			const values = {
				text_mm34jrzj: guest ? `${name} | Guest` : `${name} | Member ID: ${memberId}`,
				single_select7pl9kuz: guest ? 'No' : 'Yes',
				...(guest ? { single_selectis1ajb9: 'Other' } : { [ACTIVITY_TYPES_COLUMN]: { labels } }),
				long_text3mhw34i5: mode === 'feedback' ? '' : notes,
				long_texta8lzlxn7: feedback,
				color_mm1rha8b: { label: 'New' },
				...(listed ? { text_mm4v28x7: memberId } : {}),
				...(guest ? { email_mkrh6fvx: { email, text: email } } : {})
			};
			const result = await client.request<{ create_item: { id: string } }>(
				`mutation ($board: ID!, $name: String!, $values: JSON!) {
					create_item(board_id:$board,item_name:$name,column_values:$values,create_labels_if_missing:true) { id }
				}`,
				{
					board: ACTIVITY_BOARD_ID,
					name: `${guest ? 'Guest Pass' : labels.join(', ')} - ${name}`,
					values: JSON.stringify(values)
				}
			);
			if (result.create_item?.id) {
				if (mode !== 'feedback') {
					const summary = guest ? 'A guest checked in.' : selected.length
						? 'Member check-in · ' + labels.join(', ')
						: 'A member checked in.';
					const actor = guest ? abbreviatedName(name) : listed ? name : 'Unlisted member';
					try {
						await platform!.env.DB.prepare(
							'INSERT INTO colab_checkins (monday_item_id, summary, actor_label) VALUES (?, ?, ?) ON CONFLICT(monday_item_id) DO NOTHING'
						).bind(result.create_item.id, summary, actor).run();
					} catch {
						console.error('Could not add confirmed kiosk check-in to recent activity.');
						return { saved: true, notice: 'Check-in recorded. The recent activity feed could not be updated.' };
					}
				}
				return { saved: true };
			}
		} catch {
			// A timeout can occur after Monday has accepted the submission.
		}
		return fail(502, {
			message: 'Could not confirm your submission. Please check with a CoLab admin.'
		});
	}
};
