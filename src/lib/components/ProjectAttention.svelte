<script lang="ts">
	import { alertLabel, type AttentionItem } from '$lib/project-workspace';
	let {
		items,
		reviewState,
		retry
	}: { items: AttentionItem[]; reviewState: string; retry: () => void } = $props();
	let all = $state(false);
</script>

<aside class="attention" aria-label="Needs attention">
	<header>
		<h2>Needs attention</h2>
		<b>{items.length}</b>
	</header>
	{#each all ? items : items.slice(0, 5) as item (item.key + item.group + item.href + item.detail)}
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<a
			href={item.href}
			data-sveltekit-reload={item.group === 'Unreviewed submissions'}
			class:urgent={['Consent objections', 'Overdue tasks'].includes(item.group)}
		>
			<b>{item.title}</b>
			<span>{alertLabel(item)}</span>
			<strong>{item.action} →</strong></a
		>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	{:else}
		{#if !reviewState}<p>Nothing needs attention right now.</p>{/if}
	{/each}
	{#if items.length > 5}<button type="button" aria-expanded={all} onclick={() => (all = !all)}
			>{all ? 'Show fewer' : 'View all ' + items.length + ' actions'}</button
		>{/if}
	{#if reviewState}<small>{reviewState}</small>
		{#if !reviewState.includes('…')}<button type="button" onclick={retry}>Retry</button>{/if}
	{/if}
</aside>

<style>
	.attention {
		background: #fff4ec;
		color: #4e2b21;
		padding: 1rem;
		border: 1px solid #edc5af;
		border-radius: 1rem;
		overflow-wrap: anywhere;
		display: grid;
		gap: 0.55rem;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem;
	}
	header b {
		background: #90391f;
		color: white;
		border-radius: 2rem;
		padding: 0.22rem 0.55rem;
		font-size: 0.8rem;
	}
	.attention h2 {
		font-size: 1.08rem;
		line-height: 1.2;
		margin: 0;
		color: inherit;
	}
	.attention a {
		display: grid;
		gap: 0.25rem;
		background: white;
		padding: 0.7rem;
		border-radius: 0.6rem;
		border-left: 3px solid #d69546;
		font-size: 0.84rem;
		color: #382e26;
		text-decoration: none;
	}
	.attention a.urgent {
		border-color: #b43325;
	}
	.attention a:hover {
		box-shadow: inset 0 0 0 1px #bb704a;
	}
	.attention span,
	small,
	p {
		color: #785039;
		font-size: 0.78rem;
		line-height: 1.4;
	}
	strong,
	button {
		color: #194639;
		font-size: 0.78rem;
		font-weight: 750;
	}
	button {
		cursor: pointer;
		background: none;
		border: none;
		padding: 0.5rem;
		text-decoration: underline;
	}
</style>
