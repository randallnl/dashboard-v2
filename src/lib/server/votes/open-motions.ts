import { EquipmentRequestRepository, ProjectEventRepository, VoteRepository } from '$lib/server/db';
import type { VoteDirectory } from '$lib/server/monday/votes';
import { communityConsentVotes, equipmentConsentVotes } from './eligibility';

export async function openMotions(
	db: D1Database,
	directory: VoteDirectory,
	includeCommunity: boolean
) {
	const [motions, community, equipment, archived] = await Promise.all([
		directory.listMotions(),
		includeCommunity ? new ProjectEventRepository(db).list({ source: 'community' }) : [],
		new EquipmentRequestRepository(db).list(),
		new VoteRepository(db).archivedKeys()
	]);
	return [
		...motions,
		...communityConsentVotes(community),
		...equipmentConsentVotes(equipment)
	].filter((vote) => !archived.has(vote.id));
}
