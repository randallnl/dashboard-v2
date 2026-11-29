<script lang="ts">
	import { resolve } from '$app/paths';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head>
	<title>Queerlective links</title>
	<meta name="description" content="Explore Queerlective projects, opportunities, and resources." />
</svelte:head>

<main class="quick-links-page" id="main-content">
	<section class="quick-links-shell" aria-labelledby="quick-links-title">
		<header>
			<img class="quick-links-logo" src="/images/queerlective-logo.png" alt="Queerlective" />
			<p class="eyebrow">Queerlective</p>
			<h1 id="quick-links-title">Worth a closer look.</h1>
			<p class="quick-links-intro">
				Projects, opportunities, resources, and good things happening in our community.
			</p>
		</header>

		{#if data.links.length}
			<nav class="quick-links-list" aria-label="Featured Queerlective links">
				{#each data.links as link (link.id)}
					<div>
						{#if link.url}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a class="quick-link-card" href={link.url} target="_blank" rel="noreferrer">
								{#if link.image}<img src={link.image} alt="" />{:else}<span
										class="quick-links-image"
										aria-hidden="true">↗</span
									>{/if}
								<span
									><strong>{link.title}</strong>{#if link.description}<small
											>{link.description}</small
										>{/if}</span
								>
								<span class="quick-links-arrow" aria-hidden="true">↗</span>
							</a>
						{:else}
							<div class="quick-link-card unavailable">
								{#if link.image}<img src={link.image} alt="" />{:else}<span
										class="quick-links-image"
										aria-hidden="true">↗</span
									>{/if}
								<span
									><strong>{link.title}</strong>{#if link.description}<small
											>{link.description}</small
										>{/if}</span
								>
								<span class="quick-links-pending">Link coming soon</span>
							</div>
						{/if}
						{#if data.viewerCapabilities?.isAdmin && !data.isViewingAs}
							<a
								class="project-details-shortcut"
								href={resolve('/items/[source]/[id]', { source: 'project', id: link.id })}
								aria-label={`Project details for ${link.title}`}>Project details</a
							>
						{/if}
					</div>
				{/each}
			</nav>
		{:else}
			<p class="quick-links-empty">New links are on their way.</p>
		{/if}
	</section>
</main>

<style>
	.project-details-shortcut {
		display: inline-block;
		margin: 0.25rem 0 0 0.75rem;
		padding: 0.25rem;
		color: inherit;
		font-size: 0.875rem;
		text-decoration: underline;
	}
</style>
