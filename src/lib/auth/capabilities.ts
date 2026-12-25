import type { Member, MemberCapabilities } from '$lib/types/domain';

function normalizedMembershipType(member: Pick<Member, 'membershipType'>): string {
	return member.membershipType.trim().toLocaleLowerCase('en-US');
}

export function isVolunteerMember(member: Pick<Member, 'membershipType'>) {
	return normalizedMembershipType(member).includes('volunteer');
}

// Current Monday labels and earlier CoLab membership names.
const coLabMemberships = new Set([
	'colab member',
	'colab membership',
	'colab only member',
	'colab only membership',
	'general membership(retail + colab)',
	'full colab + retail member',
	'full membership',
	'key holder',
	'keyholder'
]);

export function isCoLabMember(member: Pick<Member, 'membershipType'>) {
	const membershipType = normalizedMembershipType(member);
	return coLabMemberships.has(
		membershipType.replace(/\s*\(\s*/gu, '(').replace(/\s*\+\s*/gu, ' + ')
	);
}

export function memberCapabilities(member: Pick<Member, 'membershipType'>): MemberCapabilities {
	const membershipType = normalizedMembershipType(member);
	const isAdmin = membershipType === 'admin';
	const isRetailOnly = membershipType === 'retail only member';
	const canViewLockboxCode =
		isAdmin ||
		membershipType.includes('key holder') ||
		membershipType.includes('keyholder') ||
		membershipType.includes('colab member');
	const canManageProjects =
		isAdmin ||
		(!isRetailOnly &&
			(membershipType.includes('key holder') ||
				membershipType.includes('keyholder') ||
				membershipType.includes('colab member')));

	return {
		isAdmin,
		isRetailOnly,
		canViewAdminTools: isAdmin,
		canProcessRetail: isAdmin || isCoLabMember(member),
		canManageProjects,
		canViewShifts: !isRetailOnly,
		canViewOpenOrders: !isRetailOnly,
		canSubmitCommunityEvents: !isRetailOnly,
		canViewLockboxCode,
		canViewCalendar: true,
		canVote: !isRetailOnly
	};
}
