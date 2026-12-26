<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import type { Readiness } from '$lib/project-readiness';
	import EventChecklist from './EventChecklist.svelte';

	let { rows, showCompleted }: { rows: Readiness[]; showCompleted: boolean } = $props();
	let search = $state(''),
		scope = $state('upcoming'),
		busy = $state(''),
		message = $state(''),
		failed = $state(false);
	const channels = ['links', 'shopify', 'discord', 'social'] as const;
	const visible = $derived(
		rows
			.filter(
				(r) =>
					(r.event || (scope === 'all' && r.p.source === 'project')) &&
					(showCompleted || r.active) &&
					(scope === 'all' || (scope === 'past' ? r.past : !r.past)) &&
					r.p.title.toLowerCase().includes(search.trim().toLowerCase())
			)
			.sort((a, b) =>
				scope === 'past'
					? b.p.dateValue.localeCompare(a.p.dateValue)
					: (a.p.dateValue || 'z').localeCompare(b.p.dateValue || 'z')
			)
	);
	async function publish(row: Readiness, channel: 'links' | 'shopify') {
		if (busy) return;
		const links = channel === 'links';
		const action = links
			? row.f.listed
				? 'Remove from Queerlective Links'
				: 'Add to public Queerlective Links'
			: row.f.shopify
				? 'Update the public Shopify post'
				: 'Publish to Shopify';
		if (
			!confirm(
				action +
					'?\n\n' +
					[
						row.p.title,
						row.p.dateValue,
						row.p.location,
						row.p.record.registrationUrl || 'No registration link'
					]
						.filter(Boolean)
						.join('\n')
			)
		)
			return;
		busy = row.p.id + channel;
		message = '';
		failed = false;
		try {
			const response = await fetch(
				links ? '/api/admin/quick-links' : '/api/admin/shopify/event-posts',
				{
					method: links ? 'PATCH' : 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ projectId: row.p.id, included: !row.f.listed })
				}
			);
			const result = (await response.json()) as { message?: string };
			if (!response.ok) throw new Error(result.message || 'Could not update this channel.');
			message =
				row.p.title +
				' · ' +
				(result.message || (row.f.listed ? 'Removed from Links' : 'Added to Links'));
			await invalidateAll();
		} catch (e) {
			failed = true;
			message = e instanceof Error ? e.message : 'Refresh to verify publishing status.';
		} finally {
			busy = '';
		}
	}
</script>

<section class="publishing">
	<header>
		<div>
			<h2>Publishing</h2>
			<p>
				Check each project’s public details before publishing. Status reflects dashboard records.
			</p>
		</div>
		<div class="filters">
			<input
				type="search"
				placeholder="Find a project"
				aria-label="Find a project"
				bind:value={search}
			/>
			<select bind:value={scope} aria-label="Publishing period"
				><option value="upcoming">Upcoming &amp; undated events</option><option value="past"
					>Past events</option
				><option value="all">All projects</option></select
			>
		</div>
	</header>
	{#if message}<p class:failed role="status">{message}</p>{/if}
	<div class="matrix headings">
		<span>Project · {visible.length}</span><span>Links</span><span>Shopify</span><span>Discord</span
		><span>Social</span>
	</div>
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	{#each visible as row (row.p.id)}
		{@const p = row.p}
		{@const f = row.f}
		<article>
			<div class="matrix">
				<a class="event" href={row.publicDetails}
					><b>{p.title}</b><small>{p.dateValue || 'Date TBD'} · Public details ↗</small></a
				>
				{#each channels as channel (channel)}
					{@const check = row.checks.find((c) => c.key === channel)!}
					<div class="cell" class:done={check.done}>
						<small class="mobile">{channel}</small>
						{#if check.skip && !check.done && !(channel === 'social' && f.social) && !(channel === 'discord' && f.discord === null && f.guild)}
							<small>Skipped</small>
						{:else if channel === 'links'}
							<button disabled={!!busy} onclick={() => publish(row, 'links')}
								>{busy === p.id + channel
									? 'Saving…'
									: f.listed
										? 'Listed · remove'
										: '+ Add'}</button
							>
						{:else if channel === 'shopify'}
							{#if f.shopify && f.shopify.startsWith('https://')}<a
									href={f.shopify}
									target="_blank"
									rel="noreferrer">Published ↗</a
								>{/if}
							{#if row.past && row.adminArticle}<a
									href={row.adminArticle}
									target="_blank"
									rel="noreferrer">Manage ↗</a
								>
							{:else}<button disabled={!!busy} onclick={() => publish(row, 'shopify')}
									>{busy === p.id + channel
										? 'Saving…'
										: f.shopify
											? 'Update'
											: '+ Publish'}</button
								>{/if}
						{:else if channel === 'discord'}
							{#if f.discord && f.announcement}<a
									href={'https://discord.com/events/' + f.guild + '/' + f.discord}
									target="_blank"
									rel="noreferrer">Announced ↗</a
								>
							{:else}<a href={row.href + '#discord-publish'}
									>{f.discord ? 'Created · announce' : f.guild ? 'Pending' : '+ Create'}</a
								>{/if}
						{:else}
							<a href={row.social}>{f.social || '+ Draft'} ↗</a>
						{/if}
					</div>
				{/each}
			</div>
			<EventChecklist {row} />
		</article>
	{:else}<p>No matching projects. Try a different period or search.</p>{/each}
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
</section>

<style>
	.publishing {
		margin-top: 1rem;
		background: #fcfcf9;
		border: 1px solid #ced9cf;
		border-radius: 1rem;
		padding: clamp(0.75rem, 2vw, 1.4rem);
		color: #1b4636;
		container-type: inline-size;
	}
	.publishing h2 {
		font-size: 1.4rem;
		margin: 0;
	}
	.publishing p {
		font-size: 0.86rem;
		line-height: 1.5;
		margin: 0.5rem 0 1rem;
	}
	.publishing .failed {
		color: #973724;
	}
	.filters {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}
	.filters > * {
		font: inherit;
		font-size: 0.85rem;
		flex: 1;
		min-width: min(13rem, 100%);
		border: 1px solid #bccec1;
		background: white;
		color: inherit;
		border-radius: 0.55rem;
		padding: 0.65rem;
	}
	.matrix {
		display: grid;
		grid-template-columns: minmax(0, 2.3fr) repeat(4, minmax(0, 1fr));
		align-items: center;
		gap: 0.4rem;
		padding: 0.8rem;
		font-size: 0.82rem;
	}
	.headings,
	.mobile {
		text-transform: uppercase;
		font-size: 0.69rem;
		letter-spacing: 0.06em;
		font-weight: 800;
	}
	.headings {
		text-align: center;
	}
	.headings span:first-child {
		text-align: left;
	}
	.publishing article {
		border: 1px solid #d6e0d8;
		background: white;
		border-radius: 0.8rem;
		overflow: hidden;
		margin-bottom: 0.65rem;
	}
	.publishing a {
		color: inherit;
	}
	.event {
		display: grid;
		gap: 0.3rem;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.event b {
		font-size: 0.9rem;
	}
	.event small {
		font-size: 0.74rem;
		color: #557264;
	}
	.cell {
		display: grid;
		justify-items: center;
		gap: 0.25rem;
		font-size: 0.76rem;
		text-align: center;
		background: #f1f3f0;
		color: #41574d;
		border-radius: 0.65rem;
		line-height: 1.4;
		padding: 0.5rem 0.15rem;
		overflow-wrap: anywhere;
	}
	.cell.done {
		background: #def2e4;
		color: #14543a;
	}
	.cell button {
		background: none;
		border: none;
		color: inherit;
		cursor: pointer;
		font: inherit;
		text-decoration: underline;
		padding: 0.15rem;
	}
	.cell a,
	.cell button {
		font-weight: 650;
		text-transform: capitalize;
	}
	.mobile {
		display: none;
	}
	@container (max-width:640px) {
		.matrix {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.event {
			grid-column: 1/-1;
			margin-bottom: 0.4rem;
		}
		.headings {
			display: none;
		}
		.mobile {
			display: block;
		}
		.cell {
			align-self: stretch;
			align-content: center;
		}
	}
</style>
