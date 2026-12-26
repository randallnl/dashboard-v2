<script lang="ts">
	import { instagramFormat } from '$lib/social/instagram-image';
	import type { SocialPost, SocialPostChannel } from '$lib/types/domain';
	import type { FacebookPage } from '$lib/social/performance';
	let {
		post,
		channel,
		busy,
		dirty,
		working = $bindable(false),
		published
	}: {
		post: SocialPost;
		channel: SocialPostChannel;
		busy: boolean;
		dirty: boolean;
		working: boolean;
		published: (post: SocialPost) => void;
	} = $props();
	let page = $state<FacebookPage | null>(null);
	let assetId = $state('');
	let loading = $state(false),
		failure = $state('');
	const images = $derived(post.assets.filter((asset) => instagramFormat(asset)));
	const image = $derived(images.find((asset) => asset.id === assetId));
	async function checkPage() {
		loading = true;
		failure = '';
		try {
			const response = await fetch('/api/social/meta?target=page');
			const result = (await response.json()) as FacebookPage & { message?: string };
			if (!response.ok) throw new Error(result.message || 'Unable to read the linked Page.');
			page = result;
		} catch (cause) {
			failure = cause instanceof Error ? cause.message : 'Unable to load Page.';
		} finally {
			loading = false;
		}
	}
	async function publish() {
		if (!page || busy || dirty || working || channel.status === 'published' || (assetId && !image))
			return;
		if (
			!window.confirm(
				'Publish to ' +
					page.name +
					' on Facebook now?\n\n' +
					channel.copy +
					'\n\n' +
					(image?.filename || 'Text only')
			)
		)
			return;
		failure = '';
		working = true;
		try {
			const response = await fetch('/api/social/posts/' + post.id + '/publish/facebook', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ pageId: page.id, assetId, caption: channel.copy })
			});
			const result = (await response.json()) as { post?: SocialPost; message?: string };
			if (!response.ok || !result.post)
				throw new Error(result.message || 'Check the Page before retrying.');
			published(result.post);
		} catch (cause) {
			failure = cause instanceof Error ? cause.message : 'Check Facebook before retrying.';
		} finally {
			working = false;
		}
	}
</script>

<section class="facebook" aria-label="Facebook Page">
	<h3>Facebook Page</h3>
	{#if channel.status === 'published'}
		<strong>Published {new Date(channel.publishedAt).toLocaleString()}</strong>
		{#if channel.publishedUrl}
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a href={channel.publishedUrl} target="_blank" rel="noreferrer">View live post ↗</a>
		{/if}
	{:else if !page}
		<button type="button" disabled={loading || busy} onclick={checkPage}
			>{loading ? 'Checking…' : 'Find linked Facebook Page'}</button
		>
	{:else}
		<strong>{page.name}</strong>
		<label
			>Visual
			<select bind:value={assetId} disabled={working}>
				<option value="">Text only</option>
				{#each images as asset (asset.id)}<option value={asset.id}>{asset.filename}</option>{/each}
			</select>
		</label>
		{#if image}<img src={'/api/social/assets/' + image.id} alt={image.filename} />{/if}
		{#if dirty}<span>Save changes before publishing.</span>{/if}
		<button
			type="button"
			disabled={busy || dirty || working || (!!assetId && !image)}
			onclick={publish}>{working ? 'Publishing…' : 'Publish to Facebook now'}</button
		>
	{/if}
	{#if failure}<span role="alert">{failure}</span>{/if}
</section>

<style>
	.facebook {
		display: grid;
		gap: 0.7rem;
		background: #e8effa;
		border: 1px solid #b7cce5;
		border-radius: 0.9rem;
		padding: 1rem;
		color: #234d78;
		overflow-wrap: anywhere;
	}
	.facebook h3 {
		font-size: 1.05rem;
		margin: 0;
	}
	label {
		display: grid;
		gap: 0.4rem;
		min-width: 0;
	}
	button,
	select {
		font: inherit;
		padding: 0.7rem;
		border-radius: 0.6rem;
		border: 1px solid #b7cce5;
		min-width: 0;
	}
	button {
		background: #234d78;
		color: white;
		cursor: pointer;
		font-weight: 750;
	}
	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
	img {
		width: 7rem;
		max-height: 8rem;
		object-fit: contain;
	}
</style>
