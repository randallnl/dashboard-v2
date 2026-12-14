import { fail, redirect } from '@sveltejs/kit';
import { AuthRepository, MemberRepository } from '$lib/server/db';
import { isPlausibleEmail } from '$lib/server/auth/service';
import {
	SESSION_LIFETIME_MS,
	MAGIC_LINK_LIFETIME_MS,
	AUTH_RATE_LIMIT_WINDOW_MS,
	AUTH_RATE_LIMIT_MAX_REQUESTS
} from '$lib/server/auth/config';
import { setSessionCookie } from '$lib/server/auth/cookies';
import { createOpaqueToken, hashToken, expiresAt } from '$lib/server/security/tokens';
import { MemberDirectory, normalizeEmail } from '$lib/server/monday/members';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import type { Actions, PageServerLoad } from './$types';

const validToken = /^[A-Za-z0-9_-]{43}$/u;
type Registration = { email: string; name: string; task_id: string };
function taskId(url: URL) {
	const task = url.searchParams.get('task') ?? '';
	return /^\d{1,30}$/.test(task) ? task : '';
}

export const load: PageServerLoad = async ({ url, platform, setHeaders, locals }) => {
	setHeaders({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
	if (locals.session) redirect(303, '/volunteer');
	const token = url.searchParams.get('token');
	if (token === null) return { stage: 'signup' as const, task: taskId(url) };
	const registration = validToken.test(token)
		? await platform!.env.DB.prepare(
				'SELECT email,name FROM volunteer_registrations WHERE token_hash=? AND expires_at>? AND claimed_at IS NULL'
			)
				.bind(await hashToken(token), new Date().toISOString())
				.first<Registration>()
		: null;
	return registration
		? { stage: 'confirm' as const, registration, token }
		: { stage: 'expired' as const };
};

export const actions = {
	request: async ({ platform, locals, request, getClientAddress }) => {
		if (locals.session) redirect(303, '/volunteer');
		const env = platform!.env;
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const email = normalizeEmail(String(form.get('email') ?? ''));
		const task = String(form.get('task') ?? '');
		const values = { name, email };
		if (
			!name ||
			name.length > 100 ||
			/[\r\n]/.test(name) ||
			!isPlausibleEmail(email) ||
			/[<>,;:]/.test(email) ||
			form.get('consent') !== 'on'
		)
			return fail(400, {
				values,
				message: 'Enter your name and a valid email address, then check the agreement.'
			});
		const now = new Date();
		const auth = new AuthRepository(env.DB);
		const cutoff = new Date(now.getTime() - AUTH_RATE_LIMIT_WINDOW_MS).toISOString();
		const rate = async (key: string) =>
			auth.recordAuthRequest(await hashToken('volunteer-signup:' + key), now.toISOString(), cutoff);
		if (
			(await rate('ip:' + getClientAddress())) > 25 ||
			(await rate('email:' + email)) > AUTH_RATE_LIMIT_MAX_REQUESTS
		)
			return fail(429, {
				message: 'Too many requests. Please wait 15 minutes before trying again.',
				values
			});
		const token = await createOpaqueToken();
		const link = new URL('/volunteer/signup', env.DASHBOARD_URL);
		link.searchParams.set('token', token.value);
		await env.DB.prepare('DELETE FROM volunteer_registrations WHERE expires_at<=?')
			.bind(now.toISOString())
			.run();
		const saved = await env.DB.prepare(
			`INSERT INTO volunteer_registrations(email,name,token_hash,task_id,expires_at)
 VALUES (?,?,?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,token_hash=excluded.token_hash,
 task_id=excluded.task_id,expires_at=excluded.expires_at WHERE claimed_at IS NULL`
		)
			.bind(
				email,
				name,
				token.hash,
				/^\d{1,30}$/.test(task) ? task : '',
				expiresAt(MAGIC_LINK_LIFETIME_MS, now)
			)
			.run();
		if (!saved.meta.changes)
			return fail(409, {
				message: 'A confirmation is in progress. Please try again later.',
				values
			});
		try {
			await env.EMAIL.send({
				to: email,
				from: { email: env.LOGIN_FROM_EMAIL, name: env.LOGIN_FROM_NAME },
				subject: 'Confirm your Queerlective volunteer sign-up',
				text: [
					'Confirm your email to create a Queerlective Volunteer membership or sign in to your existing account.',
					link.href,
					'This link expires in 15 minutes. If you did not request it, ignore this message.'
				].join('\n\n')
			});
		} catch {
			await env.DB.prepare('DELETE FROM volunteer_registrations WHERE token_hash=?')
				.bind(token.hash)
				.run();
			return fail(503, {
				message: 'We couldn’t send the confirmation email. Please try again.',
				values
			});
		}
		return { sent: true, email };
	},
	confirm: async ({ request, platform, cookies, locals }) => {
		if (locals.session) redirect(303, '/volunteer');
		const env = platform!.env;
		const token = String((await request.formData()).get('token') ?? '');
		if (!validToken.test(token)) return fail(400, { message: 'Request a new verification link.' });
		const hash = await hashToken(token);
		const now = new Date();
		const pending = await env.DB.prepare(
			`UPDATE volunteer_registrations SET claimed_at=?1
 WHERE token_hash=?2 AND expires_at>?1 AND claimed_at IS NULL RETURNING email,name,task_id`
		)
			.bind(now.toISOString(), hash)
			.first<Registration>();
		if (!pending)
			return fail(409, { message: 'This link is unavailable. Request a new verification link.' });
		const session = await createOpaqueToken();
		try {
			const directory = new MemberDirectory(
				new MondayClient(await mondayToken(env.MONDAY_API_TOKEN))
			);
			const member = await directory.registerVolunteer(pending.name, pending.email);
			await new MemberRepository(env.DB).upsert(member, now.toISOString());
			await new AuthRepository(env.DB).createSession({
				sessionHash: session.hash,
				email: member.email,
				memberId: member.id,
				expiresAt: expiresAt(SESSION_LIFETIME_MS, now)
			});
		} catch {
			await env.DB.prepare('UPDATE volunteer_registrations SET claimed_at=NULL WHERE token_hash=?')
				.bind(hash)
				.run();
			return fail(503, {
				message:
					'We couldn’t finish confirming your membership. Please retry or contact Queerlective.'
			});
		}
		await env.DB.prepare('DELETE FROM volunteer_registrations WHERE token_hash=?').bind(hash).run();
		setSessionCookie(cookies, session.value);
		redirect(303, pending.task_id ? '/volunteer#task-' + pending.task_id : '/volunteer');
	}
} satisfies Actions;
