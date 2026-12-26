import { moveEventTime } from '$lib/server/monday/event-time';
import {
	loadMemberContext,
	requireAdmin,
	requireProjectManager
} from '$lib/server/auth/member-context';
import { ProjectEventRepository } from '$lib/server/db';
import { MondayClient, mondayToken } from '$lib/server/monday/client';
import { EventDirectory, type ProjectEventUpdate } from '$lib/server/monday/events';
import { refreshPublishedShopifyEventPost } from '$lib/server/shopify/published-event-sync';
import type { ProjectEventSource } from '$lib/types/domain';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

const DATE = /^\d{4}-\d{2}-\d{2}$/u;

function httpUrl(value: string): string {
	try {
		const url = new URL(value);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
	} catch {
		return '';
	}
}

export const POST: RequestHandler = async ({ request, locals, platform }) => {
	const env = platform!.env;
	const context = await loadMemberContext({ session: locals.session, env });
	const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	const source = body?.source === 'project' || body?.source === 'community' ? body.source : null;
	const eventId = typeof body?.eventId === 'string' ? body.eventId.trim() : '';
	if (!source || !eventId) error(400, 'A valid project or event is required.');
	if (source === 'project') requireProjectManager(context);
	else requireAdmin(context);

	const repository = new ProjectEventRepository(env.DB);
	const existing = await repository.findById(source, eventId);
	if (!existing) error(404, 'Project or event not found.');
	const existingRegistrationUrl =
		typeof existing.record.registrationUrl === 'string' ? existing.record.registrationUrl : '';
	const requestedRegistrationUrl =
		typeof body?.registrationUrl === 'string'
			? body.registrationUrl.trim()
			: existingRegistrationUrl;

	const update: ProjectEventUpdate = {
		title: typeof body?.title === 'string' ? body.title.trim() : '',
		dateValue: typeof body?.dateValue === 'string' ? body.dateValue.trim() : '',
		endDateValue: typeof body?.endDateValue === 'string' ? body.endDateValue.trim() : '',
		status: typeof body?.status === 'string' ? body.status.trim() : '',
		location: typeof body?.location === 'string' ? body.location.trim() : '',
		description: typeof body?.description === 'string' ? body.description.trim() : '',
		registrationUrl: source === 'project' ? httpUrl(requestedRegistrationUrl) : ''
	};
	if (existing.record.communityLed && !update.status) update.status = 'Pending';
	const hasValidStartDate = DATE.test(update.dateValue);
	if (
		!update.title ||
		update.title.length > 255 ||
		(source === 'community' && !hasValidStartDate) ||
		(source === 'project' && update.dateValue && !hasValidStartDate) ||
		(update.endDateValue && !DATE.test(update.endDateValue)) ||
		update.description.length > 10_000 ||
		(source === 'project' && requestedRegistrationUrl && !update.registrationUrl)
	) {
		error(400, 'Enter a title, valid dates, a valid registration link, and a description under 10,000 characters.');
	}
	if (update.endDateValue && (!update.dateValue || update.endDateValue < update.dateValue)) {
		error(400, 'The end date cannot be before the start date.');
	}

	const startAt = moveEventTime(update.dateValue, existing.record.startAt, body?.startTime);
	const endAt = source === 'project'
		? moveEventTime(update.endDateValue, existing.record.endAt, body?.endTime)
		: '';
	if (startAt === null || endAt === null) {
		error(400, 'Choose a valid Eastern time for each selected date. Some times are skipped when daylight saving begins.');
	}
	if (startAt && endAt && endAt < startAt) {
		error(400, 'The end time cannot be before the start time. For overnight events, choose a later end date.');
	}
	update.startAt = startAt;
	update.endAt = endAt;
	await new EventDirectory(new MondayClient(await mondayToken(env.MONDAY_API_TOKEN))).update(
		source as ProjectEventSource,
		eventId,
		update,
		existing
	);
	const record = {
		...existing,
		title: update.title,
		dateValue: update.dateValue,
		endDateValue: source === 'project' ? update.endDateValue : '',
		status: update.status,
		location: source === 'project' ? update.location : existing.location,
		record: {
			...existing.record,
			startAt,
			endAt,
			description: update.description,
			...(source === 'project' ? { registrationUrl: update.registrationUrl } : {})
		},
		syncedAt: new Date().toISOString()
	};
	await repository.upsert(record);
	if (source === 'project') {
		platform!.ctx.waitUntil(
			refreshPublishedShopifyEventPost({ env, previous: existing, event: record }).catch((cause) => {
				console.error(
					JSON.stringify({
						event: 'shopify_event_post_auto_update_failed',
						projectId: record.id,
						message: cause instanceof Error ? cause.message : 'Unknown error'
					})
				);
			})
		);
	}
	return json(
		{ record, message: 'Project or event updated in Monday.' },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
