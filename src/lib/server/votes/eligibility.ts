import { isCommunityEvent } from '$lib/community-consent';
import type { EquipmentRequest, ProjectEventRecord, Vote } from '$lib/types/domain';
import { consentDeadline } from '$lib/server/monday/votes';

function recordString(record: Record<string, unknown>, key: string): string {
	return typeof record[key] === 'string' ? record[key] : '';
}

export function communityConsentVote(record: ProjectEventRecord): Vote | null {
	if (!isCommunityEvent(record) || record.status.trim().toLocaleLowerCase('en-US') !== 'pending') {
		return null;
	}
	// A project cannot age out of review before the first round of notices.
	const waiting =
		record.consentStartedAt === '' || (record.source === 'project' && !record.consentStartedAt);
	const createdText =
		record.consentStartedAt || recordString(record.record, 'creationLog') || record.syncedAt;
	let created = new Date(createdText);
	if (waiting && Number.isNaN(created.getTime())) {
		created = new Date(record.syncedAt);
	}
	if (Number.isNaN(created.getTime())) return null;
	const submittedAt = created.toISOString();
	const itemId = recordString(record.record, 'itemId') || record.id;
	return {
		id: `community:${record.id}`,
		type: 'Consent Vote',
		question: record.title,
		eventDate: record.dateValue,
		eventLocation: record.location,
		eventStartAt: recordString(record.record, 'startAt'),
		details: recordString(record.record, 'description'),
		submittedAt,
		deadline: waiting ? '' : consentDeadline(submittedAt),
		submittedBy:
			record.source === 'project'
				? recordString(record.record, 'organizerName').trim()
				: record.owner.trim(),
		titleUrl: `/items/${record.source}/${encodeURIComponent(itemId)}`
	};
}

export function communityConsentVotes(
	records: ProjectEventRecord[],
	now: Date = new Date()
): Vote[] {
	return records
		.map(communityConsentVote)
		.filter((vote): vote is Vote => vote !== null)
		.filter(
			(vote) =>
				!vote.deadline || (new Date(vote.submittedAt) <= now && new Date(vote.deadline) > now)
		);
}

function estimatedCostLabel(value: string): string {
	const normalized = value.trim();
	if (!normalized) return '';
	return normalized.startsWith('$') ? normalized : `$${normalized}`;
}

export function equipmentConsentVotes(
	requests: EquipmentRequest[],
	now: Date = new Date()
): Vote[] {
	return requests.flatMap((request) => {
		const created = new Date(request.submittedAt || request.syncedAt);
		if (Number.isNaN(created.getTime()) || created > now) return [];
		const submittedAt = created.toISOString();
		const deadline = consentDeadline(submittedAt);
		if (new Date(deadline) <= now) return [];
		const details = [
			request.requestor ? `Requested by: ${request.requestor}` : '',
			request.estimatedCost ? `Estimated cost: ${estimatedCostLabel(request.estimatedCost)}` : '',
			request.explanation ? `Need: ${request.explanation}` : '',
			request.additionalInfo ? `Additional information: ${request.additionalInfo}` : ''
		].filter(Boolean);

		return [
			{
				id: `equipment:${request.id}`,
				type: 'Consent Vote' as const,
				question: `Material/equipment request: ${request.title}`,
				details: details.join('\n'),
				submittedAt,
				deadline,
				linkUrl: request.productUrl,
				linkLabel: request.productUrl ? 'View requested item' : ''
			}
		];
	});
}
