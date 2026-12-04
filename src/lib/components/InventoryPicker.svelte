<script lang="ts">
	import { choiceLabel, type InventoryChoice } from '$lib/inventory';
	let { items, selected = '' }: { items: InventoryChoice[]; selected?: string } = $props();
	let query = $state('');
	let id = $derived(selected);
</script>

<label
	>Find inventory item<input
		type="search"
		placeholder="Name, location or ID"
		bind:value={query}
	/></label
>
<label
	>Inventory item (optional)
	<select name="id" bind:value={id}>
		<option value="">No linked item</option>
		{#if id && !items.some((item) => item.id === id)}<option value={id}
				>Unavailable item · {id}</option
			>{/if}
		{#each items.filter((item) => item.id === id || choiceLabel(item)
					.toLowerCase()
					.includes(query.trim().toLowerCase())) as item (item.id)}
			<option value={item.id}>{choiceLabel(item)}</option>
		{/each}
	</select></label
>

<style>
	label {
		display: grid;
		gap: 0.4rem;
		font-weight: 700;
		min-width: 0;
	}
	input,
	select {
		width: 100%;
		min-width: 0;
		padding: 0.7rem;
		border: 1px solid #75937e;
		border-radius: 0.6rem;
		font: inherit;
	}
</style>
