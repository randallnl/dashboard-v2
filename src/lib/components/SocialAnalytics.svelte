<script lang="ts">
	import { onMount } from 'svelte';
	import type { PerformanceReport } from '$lib/social/performance';

	let platform = $state<'instagram' | 'facebook'>('instagram');
	let report = $state<PerformanceReport | null>(null);
	let loading = $state(true),
		failure = $state(''),
		search = $state('');
	let sort = $state<'date' | 'reach' | 'interactions' | 'views'>('date');
	let sequence = 0;
	const rows = $derived(
		(report?.rows ?? [])
			.filter((r) => r.caption.toLowerCase().includes(search.trim().toLowerCase()))
			.sort((a, b) =>
				sort === 'date' ? b.date.localeCompare(a.date) : (b[sort] ?? -1) - (a[sort] ?? -1)
			)
	);
	const number = (n: number | null) => (n === null ? '—' : n.toLocaleString());
	function total(key: 'views' | 'interactions') {
		const known = rows.flatMap((row) => (row[key] === null ? [] : [row[key]]));
		return {
			sum: known.length ? number(known.reduce((a, b) => a + b, 0)) : '—',
			count: known.length
		};
	}
	async function load(target: typeof platform) {
		const current = ++sequence;
		platform = target;
		loading = true;
		failure = '';
		report = null;
		try {
			const response = await fetch('/api/social/meta?target=' + target);
			const result = (await response.json()) as PerformanceReport & { message?: string };
			if (!response.ok)
				throw new Error(result.message || 'Check the Meta connection and try again.');
			if (current === sequence) report = result;
		} catch (cause) {
			if (current === sequence)
				failure = cause instanceof Error ? cause.message : 'Could not load analytics.';
		} finally {
			if (current === sequence) loading = false;
		}
	}
	onMount(() => {
		void load(platform);
	});
</script>

<section class="analytics" aria-label="Post performance">
	<header>
		<div>
			<h2>Post performance</h2>
			<p>Lifetime results for up to 25 recent posts, including posts made outside the dashboard.</p>
		</div>
		<div class="controls">
			<button
				type="button"
				aria-pressed={platform === 'instagram'}
				onclick={() => load('instagram')}>Instagram</button
			>
			<button type="button" aria-pressed={platform === 'facebook'} onclick={() => load('facebook')}
				>Facebook</button
			>
			<button type="button" disabled={loading} onclick={() => load(platform)}>Refresh</button>
		</div>
	</header>
	{#if loading}<p role="status">Loading post performance…</p>
	{:else if failure}<p role="alert">{failure}</p>
	{:else if report}
		<strong>{report.account}</strong> · Updated {new Date(report.fetchedAt).toLocaleString()}
		<div class="controls filters">
			<input
				type="search"
				aria-label="Search post captions"
				placeholder="Search captions"
				bind:value={search}
			/>
			<select aria-label="Sort results" bind:value={sort}>
				<option value="date">Most recent</option>
				<option value="reach"
					>{platform === 'facebook' ? 'Most unique viewers' : 'Highest reach'}</option
				>
				<option value="views">Most views</option><option value="interactions"
					>Most interactions</option
				>
			</select>
		</div>
		{#if rows.length}
			<div class="totals">
				<div>Posts<b>{rows.length}</b></div>
				{#each ['views', 'interactions'] as key (key)}
					{@const metric = total(key as 'views' | 'interactions')}
					<div>
						{key === 'views' ? 'Views' : 'Interactions'}<b>{metric.sum}</b
						>{#if metric.count !== rows.length}<small
								>Available for {metric.count} of {rows.length}</small
							>{/if}
					</div>
				{/each}
			</div>
			<p>
				{platform === 'facebook'
					? 'Unique viewers are reported per post. Interactions include reactions, comments and shares.'
					: 'Reach counts accounts per post. Interactions include likes, comments, shares and saves.'}
				A dash means the metric is unavailable.
			</p>
			{#if report.partial}<p class="notice">
					Some metrics are missing. Check {platform === 'facebook'
						? 'read_insights and pages_read_engagement'
						: 'instagram_manage_insights'} in Meta if this affects every post.
				</p>{/if}
			<div class="table-wrap">
				<table>
					<thead
						><tr
							><th>Post</th><th>{platform === 'facebook' ? 'Unique viewers' : 'Reach'}</th><th
								>Views</th
							><th>Interactions</th><th>{platform === 'facebook' ? 'Reactions' : 'Likes'}</th><th
								>Comments</th
							><th>Shares</th>{#if platform === 'instagram'}<th>Saves</th>{/if}</tr
						></thead
					>
					<tbody>
						{#each rows as row (row.id)}
							<tr
								><th scope="row">
									{#if row.url}
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
										<a href={row.url} rel="noreferrer" target="_blank"
											>{row.caption.slice(0, 100) || 'View post'} ↗</a
										>
									{:else}{row.caption.slice(0, 100) || 'Post'}{/if}
									<small>{new Date(row.date).toLocaleDateString()}</small>
								</th>
								<td>{number(row.reach)}</td><td>{number(row.views)}</td><td
									>{number(row.interactions)}</td
								>
								<td>{number(row.reactions)}</td><td>{number(row.comments)}</td><td
									>{number(row.shares)}</td
								>
								{#if platform === 'instagram'}<td>{number(row.saves)}</td>{/if}</tr
							>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}<p>
				{search ? 'No captions match this search.' : 'No published posts were returned.'}
			</p>{/if}
	{/if}
</section>

<style>
	.analytics {
		margin: 1rem 0;
		padding: clamp(0.8rem, 2vw, 1.5rem);
		border: 1px solid #d6cec1;
		border-radius: 1rem;
		background: #fffdf8;
		color: #194639;
		font-size: 0.9rem;
		overflow-wrap: anywhere;
	}
	h2 {
		font-size: 1.4rem;
		letter-spacing: -0.025em;
		margin: 0;
	}
	p {
		line-height: 1.5;
		color: #505e57;
		margin: 0.5rem 0;
	}
	header,
	.controls,
	.totals {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	header {
		justify-content: space-between;
		margin-bottom: 1rem;
	}
	button,
	select,
	input {
		background: white;
		color: #194639;
		border: 1px solid #b9cec0;
		border-radius: 0.55rem;
		padding: 0.65rem;
		font: inherit;
		max-width: 100%;
	}
	button {
		cursor: pointer;
		font-weight: 700;
	}
	button[aria-pressed='true'] {
		background: #194639;
		color: white;
	}
	.filters,
	.totals {
		margin: 1rem 0;
	}
	.totals {
		align-items: stretch;
	}
	.totals div {
		flex: 1 1 8rem;
		background: #e4eee6;
		padding: 1rem;
		border-radius: 0.9rem;
		font-weight: 650;
	}
	b {
		display: block;
		font-size: 1.6rem;
	}
	.notice {
		padding: 0.65rem;
		background: #fff1d6;
		border-radius: 0.5rem;
	}
	.table-wrap {
		overflow: auto;
	}
	table {
		border-collapse: collapse;
		width: 100%;
		font-variant-numeric: tabular-nums;
	}
	td,
	th {
		padding: 0.8rem;
		text-align: right;
		border-bottom: 1px solid #ddd6ca;
	}
	th:first-child {
		text-align: left;
		min-width: 13rem;
		max-width: 24rem;
	}
	small {
		display: block;
		margin-top: 0.3rem;
		color: #526057;
		font-weight: 500;
	}
	a {
		color: inherit;
		text-underline-offset: 0.18rem;
	}
</style>
