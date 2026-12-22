import { channels, statuses, type Outreach, type Grant, type Application } from '$lib/grants';
import {
	loadMemberContext,
	requireAdmin,
	requireWritableMemberView
} from '$lib/server/auth/member-context';
import { fail, type Action } from '@sveltejs/kit';
import { newYorkDate } from '$lib/public/colab-updates';

export async function loadGrants(db: D1Database): Promise<Application[]> {
	const [grants, contacts] = await Promise.all([
		db
			.prepare('SELECT id,details FROM grant_applications ORDER BY updated_at DESC,id')
			.all<{ id: string; details: string }>(),
		db
			.prepare('SELECT * FROM grant_outreach ORDER BY contacted_on DESC,created_at DESC')
			.all<Outreach>()
	]);
	const byGrant = new Map<string, Outreach[]>();
	for (const entry of contacts.results) {
		const list = byGrant.get(entry.grant_id) ?? [];
		list.push(entry);
		byGrant.set(entry.grant_id, list);
	}
	return grants.results.map(({ id, details }) => ({
		...(JSON.parse(details) as Grant),
		id,
		history: byGrant.get(id) ?? []
	}));
}

function validDate(value: string) {
	if (!value) return true;
	const date = new Date(value + 'T00:00:00Z');
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function cents(value: string) {
	if (!value) return null;
	return /^\d{1,10}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 100) : NaN;
}

export const saveGrant: Action = async ({ locals, platform, request }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	requireAdmin(context);
	requireWritableMemberView(context);
	const actor = context.viewer.preferredName || context.viewer.id;
	const form = await request.formData();
	const read = (key: string) => String(form.get(key) ?? '').trim();
	const id = read('id');
	const db = env.DB;
	for (const [key, value] of form) {
		if (typeof value !== 'string' || value.length > (key === 'notes' ? 10000 : 2000))
			return fail(400, { message: 'Please shorten the entry and try again.' });
	}
	const stale = () =>
		fail(409, { message: 'This record is no longer available. Refresh and try again.' });
	switch (read('intent')) {
		case 'contact': {
			const date = read('contacted_on'),
				follow = read('follow_up'),
				channel = read('channel');
			if (
				!read('contact') ||
				!date ||
				!validDate(date) ||
				date > newYorkDate() ||
				!validDate(follow) ||
				(follow && follow < date) ||
				!channels.some((c) => c === channel)
			)
				return fail(400, {
					message:
						'Enter a contact, a valid outreach date through today, and a follow-up on or after that date.'
				});
			const fields = [
				id,
				read('contact'),
				read('contact_info'),
				date,
				channel,
				read('notes'),
				follow
			];
			const result = read('entry')
				? await db
						.prepare(
							`UPDATE grant_outreach SET contact=?3,contact_info=?4,contacted_on=?5,channel=?6,notes=?7,
 completed=CASE WHEN follow_up=?8 THEN completed ELSE 0 END, follow_up=?8 WHERE id=?1 AND grant_id=?2`
						)
						.bind(read('entry'), ...fields)
						.run()
				: await db
						.prepare(
							`INSERT INTO grant_outreach(id,grant_id,contact,contact_info,contacted_on,channel,notes,follow_up,recorded_by)
 SELECT ?1,id,?3,?4,?5,?6,?7,?8,?9 FROM grant_applications WHERE id=?2`
						)
						.bind(crypto.randomUUID(), ...fields, actor)
						.run();
			if (!result.meta.changes) return stale();
			return { message: 'Outreach logged.' };
		}
		case 'complete':
		case 'reopen': {
			const result = await db
				.prepare(
					"UPDATE grant_outreach SET completed=? WHERE id=? AND grant_id=? AND follow_up<>''"
				)
				.bind(read('intent') === 'complete' ? 1 : 0, read('entry'), id)
				.run();
			if (!result.meta.changes) return stale();
			return { message: 'Follow-up updated.' };
		}
		case 'grant': {
			const status = statuses.find((s) => s === read('status'));
			if (!read('name') || !status || !validDate(read('deadline')) || !validDate(read('reminder')))
				return fail(400, { message: 'Check the grant name, status and dates.' });
			const data: Grant = {
				name: read('name'),
				funder: read('funder'),
				owner: read('owner'),
				notes: read('notes'),
				status,
				archived: form.has('archived'),
				deadline: read('deadline'),
				reminder: read('reminder'),
				website: read('website'),
				application: read('application'),
				agreement: read('agreement'),
				announcement: read('announcement'),
				potential: cents(read('potential')),
				requested: cents(read('requested')),
				received: cents(read('received'))
			};
			if ([data.potential, data.requested, data.received].some(Number.isNaN))
				return fail(400, {
					message: 'Use non-negative dollar amounts with up to two decimal places.'
				});
			const grantId = id || crypto.randomUUID();
			const result = await db
				.prepare(
					id
						? 'UPDATE grant_applications SET details=?1, updated_by=?2, updated_at=CURRENT_TIMESTAMP WHERE id=?3'
						: 'INSERT INTO grant_applications(details,updated_by,id) VALUES(?1,?2,?3)'
				)
				.bind(JSON.stringify(data), actor, grantId)
				.run();
			if (!result.meta.changes) return stale();
			return { message: 'Grant saved.', grantId };
		}
		default:
			return fail(400, { message: 'Choose a grant action.' });
	}
};
