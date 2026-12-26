import { expect, it, vi } from 'vitest';
import { notifyCommunityMembers } from './community-notices';

function fixture(announced = 1) {
	const proposal = {
		source: 'project',
		id: '42',
		title: 'Open studio',
		date_value: '2027-02-01',
		location: 'CoLab',
		announced
	};
	const members = [
		'CoLab Only Membership',
		'General Membership (Retail + CoLab)',
		'Admin',
		'Key Holder',
		'Volunteer',
		'Retail Only Member',
		'Archive'
	].map((membershipType, i) => ({ membershipType, id: String(i), email: i + '@example.org' }));
	const sent = new Set<string>();
	const start = vi.fn();
	const send = vi.fn().mockResolvedValue({});
	const DB = {
		prepare(sql: string) {
			let args: string[] = [];
			return {
				bind(...values: string[]) {
					args = values;
					return this;
				},
				async all() {
					return {
						results: sql.includes('FROM project_event_records')
							? [proposal]
							: sql.includes('FROM member_directory')
								? members
								: [...sent].map((member_id) => ({ member_id }))
					};
				},
				async run() {
					if (sql.includes('SET sent_at')) sent.add(args[2]);
					if (sql.includes('SET consent_started_at')) start(...args);
					return { meta: { changes: 1 } };
				}
			};
		}
	};
	const run = (filter = {}) =>
		notifyCommunityMembers(
			{
				DB,
				EMAIL: { send },
				DASHBOARD_URL: 'https://dashboard.example.org',
				LOGIN_FROM_EMAIL: 'colab@example.org',
				LOGIN_FROM_NAME: 'CoLab'
			} as unknown as Parameters<typeof notifyCommunityMembers>[0],
			filter
		);
	return { run, start, send, members, proposal };
}

it('sends private proposal links and retries only unsuccessful recipients before starting review', async () => {
	const { run, start, send } = fixture();
	send.mockRejectedValueOnce(new Error('temporary error'));
	expect(await run({ eventId: '42' })).toMatchObject({ sent: 3, pending: 1, started: 0 });
	expect(send.mock.calls.map(([message]) => message.to)).toEqual([
		'0@example.org',
		'1@example.org',
		'2@example.org',
		'3@example.org'
	]);
	expect(send.mock.calls[1][0].text).toContain(
		'https://dashboard.example.org/?view=colab&tab=resources&motion=community%3A42#votes'
	);
	expect(start).not.toHaveBeenCalled();
	expect(await run({ eventId: '42' })).toMatchObject({ sent: 1, pending: 0, started: 1 });
	expect(send).toHaveBeenCalledTimes(5);
	expect(send.mock.calls[4][0].to).toBe('0@example.org');
	expect(start).toHaveBeenCalledOnce();
	expect(start).toHaveBeenCalledWith(expect.any(String), 'project', '42');
});
it('waits for Discord without repeating emails', async () => {
	const { run, start, send, proposal } = fixture(0);
	await run();
	expect(start).not.toHaveBeenCalled();
	proposal.announced = 1;
	await run();
	expect(send).toHaveBeenCalledTimes(4);
	expect(start).toHaveBeenCalledOnce();
	expect(start).toHaveBeenCalledWith(expect.any(String), 'project', '42');
});
it('holds approval when a member has no email', async () => {
	const { run, start, members } = fixture();
	members[0].email = '';
	await run();
	expect(start).not.toHaveBeenCalled();
});
