<script lang="ts">
	import { resolve } from '$app/paths';
	import InventoryPanel from '$lib/components/InventoryPanel.svelte';
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();
</script>

<svelte:head
	><title>CoLab inventory station</title><meta name="robots" content="noindex" /></svelte:head
>
<main id="main-content">
	<header>
		<h1>CoLab inventory station</h1>
		{#if data.guest}<a href={resolve('/kiosk')}>← Back to activity station</a>
		{:else}<span
				>{data.editable
					? 'Staff editing · Unlock once per session'
					: 'Browse only · Staff editing is off'}</span
			>{/if}
	</header>
	{#key data.guest}<InventoryPanel
			admin={false}
			kiosk={data.guest ? 'guest' : 'station'}
			staffEdit={data.editable}
		/>{/key}
</main>

<style>
	main {
		width: min(76rem, calc(100% - 2rem));
		margin: 1.5rem auto;
	}
	header {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.8rem;
		margin-bottom: 1.5rem;
	}
	h1 {
		font-size: 1.55rem;
		max-width: none;
		margin: 0;
	}
	a {
		padding: 0.8rem;
		color: #194639;
		font-weight: 700;
	}
</style>
