export const statuses = [
	'Potential',
	'Eligible',
	'In progress',
	'Submitted',
	'Approved',
	'Received',
	'Denied',
	'Did Not Apply',
	'Not Eligible'
] as const;
export const channels = ['Email', 'Phone', 'Meeting', 'In person', 'Portal', 'Other'] as const;
export type Grant = {
	name: string;
	funder: string;
	status: (typeof statuses)[number];
	archived: boolean;
	deadline: string;
	reminder: string;
	owner: string;
	notes: string;
	website: string;
	announcement: string;
	agreement: string;
	application: string;
	potential: number | null;
	requested: number | null;
	received: number | null;
};
export type Outreach = {
	id: string;
	grant_id: string;
	contact: string;
	contact_info: string;
	contacted_on: string;
	channel: string;
	notes: string;
	follow_up: string;
	completed: number;
	recorded_by: string;
};
export type Application = Grant & { id: string; history: Outreach[] };

export function grantLink(value: string) {
	if (!value) return '';
	try {
		const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
		if (
			!url.hostname.includes('.') ||
			url.username ||
			url.password ||
			!/^https?:$/.test(url.protocol)
		)
			return '';
		return url.href;
	} catch {
		return '';
	}
}
export function inProgress(grant: Grant) {
	return !grant.archived && ['Potential', 'Eligible', 'In progress'].includes(grant.status);
}
export function due(contact: Outreach, today: string) {
	return !contact.completed && !!contact.follow_up && contact.follow_up <= today;
}
