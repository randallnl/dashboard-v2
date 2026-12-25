export type SubmissionGroup = { id: string; title: string };
export type Decision = { id: number; label: string };
export type Submission = { id: string; name: string; status: string };
export type ReviewEntry = {
	reviewer_name: string;
	kind: 'note' | 'decision';
	body: string;
	created_at: string;
};
export type SubmissionFile = { name: string; url: string; image: boolean };
export type SubmissionDetail = Submission & {
	pronouns: string;
	additional: string;
	bio: string;
	table: string;
	access: string;
	identity: string;
	website: string;
	social: string;
	adult: string;
	samples: SubmissionFile[];
	promo: SubmissionFile[];
	mondayUrl: string;
};
export type Review = { submission: SubmissionDetail; history: ReviewEntry[] };
export function submissionUrl(raw: string) {
	const value = raw.trim();
	if (!value) return '';
	try {
		const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
		if (
			!['https:', 'http:'].includes(url.protocol) ||
			!url.hostname.includes('.') ||
			url.username ||
			url.password
		)
			return '';
		return url.href;
	} catch {
		return '';
	}
}
