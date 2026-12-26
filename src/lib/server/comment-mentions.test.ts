import { describe, it, expect, vi } from 'vitest';
import { deliverMentions, mentionEmail, mentionNotices } from './comment-mentions';
const row = {
	commentId: 'c1',
	memberId: 'm1',
	email: 'alex@example.org',
	membershipType: 'Volunteer',
	source: 'project' as const,
	eventId: 'p1',
	author: 'Sam',
	title: 'Art & prints',
	body: 'Hello @Alex',
	location: '',
	adminOnly: 1,
	openToVolunteers: 0
};
function setup(rows = [row], assigned = true, claimed = true) {
	const send = vi.fn().mockResolvedValue({});
	const statuses: string[] = [];
	const prepare = vi.fn((sql: string) => ({
		bind: (...args: unknown[]) => ({
			all: async () => ({
				results: sql.includes('FROM comment_mentions') ? rows : assigned ? [{ event_id: 'p1' }] : []
			}),
			first: async () => (assigned ? { ok: true } : null),
			run: async () => {
				if (sql.includes('SET email_status=')) statuses.push(String(args[0]));
				return { meta: { changes: claimed ? 1 : 0 } };
			}
		})
	}));
	const env = {
		DB: { prepare },
		EMAIL: { send },
		DASHBOARD_URL: 'https://dashboard.example.org',
		LOGIN_FROM_NAME: 'CoLab',
		LOGIN_FROM_EMAIL: 'sender@example.org'
	} as unknown as Parameters<typeof deliverMentions>[0];
	return { env, send, prepare, statuses };
}
describe('comment mention delivery', () => {
	it('links the bell and private email to the same comment and escapes user content', async () => {
		const { env, send, statuses } = setup();
		const notices = await mentionNotices(env.DB, 'm1');
		expect(notices).toMatchObject([
			{
				id: 'mention:c1',
				href: '/items/project/p1#comment-c1',
				title: 'Sam mentioned you in Art & prints',
				detail: 'Hello @Alex'
			}
		]);
		await deliverMentions(env, 'c1');
		expect(send).toHaveBeenCalledOnce();
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				to: 'alex@example.org',
				text: expect.stringContaining('https://dashboard.example.org' + notices[0].href)
			})
		);
		expect(statuses).toEqual(['sent']);
		const mail = mentionEmail(
			{ ...row, title: 'art\nshow', body: '<script> & ' + 'a'.repeat(300) },
			env.DASHBOARD_URL
		);
		expect(mail.subject).not.toContain('\n');
		expect(mail.html).toContain('&lt;script&gt; &amp;');
		expect(mail.html).not.toContain('<script>');
		expect(mail.text).toContain('…');
	});
	it('suppresses both channels when access is revoked before delivery', async () => {
		const { env, send, statuses } = setup([row], false);
		expect(await mentionNotices(env.DB, 'm1')).toEqual([]);
		await deliverMentions(env);
		expect(send).not.toHaveBeenCalled();
		expect(statuses).toEqual(['skipped']);
	});
	it('leaves a failed recipient pending without interrupting other recipients', async () => {
		const { env, send, statuses } = setup([
			row,
			{ ...row, memberId: 'm2', email: 'other@example.org' }
		]);
		send.mockRejectedValueOnce(new Error('temporary'));
		await deliverMentions(env);
		expect(send.mock.calls.map(([message]) => message.to)).toEqual([
			'alex@example.org',
			'other@example.org'
		]);
		expect(statuses).toEqual(['sent']);
	});
	it('does not deliver a notification claimed by another worker', async () => {
		const { env, send } = setup([row], true, false);
		await deliverMentions(env);
		expect(send).not.toHaveBeenCalled();
	});
	it('shows the dashboard alert even if an email address is missing', async () => {
		const { env, send } = setup([{ ...row, email: '' }]);
		expect(await mentionNotices(env.DB, 'm1')).toHaveLength(1);
		await deliverMentions(env);
		expect(send).not.toHaveBeenCalled();
	});
});
