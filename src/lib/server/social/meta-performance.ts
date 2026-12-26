import { error } from '@sveltejs/kit';
import type { FacebookPage, PerformanceRow, PerformanceReport } from '$lib/social/performance';
import { sumKnown } from '$lib/social/performance';
import { SocialPlatformConnectionRepository } from '$lib/server/db';
import { decryptInstagramAccessToken, type InstagramConnectionEnv } from './instagram-connection';

const graph = 'https://graph.facebook.com/v27.0/';
type Account = { id: string; name: string; token: string };
type PageResult = {
	id: string;
	name: string;
	access_token?: string;
	instagram_business_account?: { id: string };
};
type Metric = { name: string; values?: { value: number }[]; total_value?: { value: number } };
type Media = {
	id: string;
	timestamp?: string;
	created_time?: string;
	permalink?: string;
	permalink_url?: string;
	caption?: string;
	message?: string;
	like_count?: number;
	comments_count?: number;
	reactions?: { summary?: { total_count?: number } };
	comments?: { summary?: { total_count?: number } };
	shares?: { count?: number };
	insights?: { data: Metric[] };
};

async function read<T>(path: string, token: string, fields: string, limit = 25) {
	const url = new URL(path, graph);
	url.search = new URLSearchParams({ fields, limit: String(limit) }).toString();
	const response = await fetch(url, {
		headers: { authorization: 'Bearer ' + token },
		signal: AbortSignal.timeout(15000)
	});
	if (!response.ok) return null;
	const result = (await response.json()) as { data?: T[] };
	return Array.isArray(result.data) ? result.data : null;
}

export async function metaAccount(env: InstagramConnectionEnv): Promise<Account> {
	const connection = await new SocialPlatformConnectionRepository(env.DB).connection();
	if (!connection) error(409, 'Connect Instagram in the Social workspace to use Meta tools.');
	const token = await decryptInstagramAccessToken(connection.encryptedAccessToken, env).catch(() =>
		error(409, 'Reconnect Meta to refresh the saved connection.')
	);
	return {
		id: connection.instagramAccountId,
		name: connection.instagramUsername || 'Instagram',
		token
	};
}

export async function linkedPage(account: Account): Promise<Account> {
	const pages = await read<PageResult>(
		'me/accounts',
		account.token,
		'id,name,access_token,instagram_business_account{id}',
		100
	);
	if (!pages)
		error(
			403,
			'Meta could not list Pages. Check pages_show_list and pages_read_engagement, then reconnect.'
		);
	const page = pages.find((p) => p.instagram_business_account?.id === account.id && p.access_token);
	if (!page?.access_token)
		error(
			409,
			'No accessible Facebook Page is linked to this Instagram account. Assign the linked Page in Meta and reconnect.'
		);
	return { id: page.id, name: page.name, token: page.access_token };
}
export function publicPage({ id, name }: Account): FacebookPage {
	return { id, name };
}

function count(value: unknown) {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function performanceRow(media: Media, facebook: boolean): PerformanceRow {
	const metric = (name: string) => {
		const item = media.insights?.data.find((entry) => entry.name === name);
		return count(item?.total_value?.value ?? item?.values?.[0]?.value);
	};
	const reactions = count(facebook ? media.reactions?.summary?.total_count : media.like_count);
	const comments = count(facebook ? media.comments?.summary?.total_count : media.comments_count);
	const shares = facebook ? count(media.shares?.count) : metric('shares');
	const saves = facebook ? null : metric('saved');
	const url = media.permalink ?? media.permalink_url ?? '';
	return {
		id: media.id,
		date: media.timestamp ?? media.created_time ?? '',
		caption: media.caption ?? media.message ?? '',
		url: url.startsWith('https://') ? url : '',
		views: metric(facebook ? 'post_media_view' : 'views'),
		reach: metric(facebook ? 'post_total_media_view_unique' : 'reach'),
		reactions,
		comments,
		shares,
		saves,
		interactions: facebook
			? sumKnown([reactions, comments, shares])
			: (metric('total_interactions') ?? sumKnown([reactions, comments, shares, saves]))
	};
}

export async function performanceReport(
	account: Account,
	facebook: boolean
): Promise<PerformanceReport> {
	const path = account.id + (facebook ? '/published_posts' : '/media');
	const basic = facebook
		? 'id,message,created_time,permalink_url'
		: 'id,caption,timestamp,permalink,like_count,comments_count';
	const fields =
		basic +
		(facebook ? ',reactions.limit(0).summary(true),comments.limit(0).summary(true),shares' : '');
	const metrics = facebook
		? 'post_media_view,post_total_media_view_unique'
		: 'reach,views,total_interactions,saved,shares';
	let media = await read<Media>(
		path,
		account.token,
		fields + ',insights.metric(' + metrics + '){name,values}'
	);
	if (!media) media = await read<Media>(path, account.token, fields);
	if (!media && facebook) media = await read<Media>(path, account.token, basic);
	if (!media)
		error(
			403,
			facebook
				? 'Check Facebook Page read access in Meta and reconnect.'
				: 'Check Instagram account access in Meta and reconnect.'
		);
	const rows = media.map((item) => performanceRow(item, facebook));
	return {
		account: account.name,
		rows,
		partial: rows.some((r) => r.reach === null || r.views === null || r.interactions === null),
		fetchedAt: new Date().toISOString()
	};
}

export async function publishFacebook(page: Account, caption: string, photo?: Blob) {
	const body = new FormData();
	body.set('message', caption);
	if (photo) body.set('source', photo, photo.type === 'image/png' ? 'visual.png' : 'visual.jpg');
	const response = await fetch(graph + page.id + (photo ? '/photos' : '/feed'), {
		method: 'POST',
		headers: { authorization: 'Bearer ' + page.token },
		body
	});
	const result = (await response.json().catch(() => null)) as {
		id?: string;
		post_id?: string;
	} | null;
	if (!response.ok)
		error(502, 'Facebook declined the post. Check the Page permissions and selected media.');
	const id = result?.post_id || result?.id;
	if (!id) error(502, 'Facebook did not confirm the post ID. Check the Page before retrying.');
	return 'https://www.facebook.com/' + encodeURIComponent(id);
}
