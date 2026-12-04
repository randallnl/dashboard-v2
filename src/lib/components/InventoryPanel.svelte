<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import InventoryPicker from './InventoryPicker.svelte';
	import { conditions, type InventoryItem, type InventoryRequest } from '$lib/inventory';
	let { admin }: { admin: boolean } = $props();
	type Item = InventoryItem & { condition: string };
	const api = resolve('/api/inventory');
	let items = $state<Item[]>([]);
	let requests = $state<InventoryRequest[]>([]);
	let query = $state('');
	let category = $state('');
	let condition = $state('');
	let stock = $state('');
	let location = $state('');
	let limit = $state(30);
	let selected = $state('');
	let editing = $state('');
	let loading = $state(true);
	let saving = $state(false);
	let message = $state('');
	let requestError = $state('');
	const categories = $derived([...new Set(items.flatMap((item) => item.category))].sort());
	const locations = $derived(
		[...new Set(items.map((item) => item.location).filter(Boolean))].sort()
	);
	const matches = $derived(
		items.filter(
			(item) =>
				(!category || item.category.includes(category)) &&
				(!condition || item.condition === condition) &&
				(!stock || item.inStock === (stock === 'in')) &&
				(!location || item.location === location) &&
				[item.name, item.id, item.description]
					.join(' ')
					.toLowerCase()
					.includes(query.trim().toLowerCase())
		)
	);
	const active = $derived(items.find((item) => item.id === selected));

	function photo(url: string) {
		return url.startsWith('/media/')
			? 'https://colab-inventory.randall-d53.workers.dev' + url
			: url;
	}
	async function read(url: string) {
		const response = await fetch(url);
		if (!response.ok) throw new Error();
		return response.json();
	}
	async function refresh() {
		loading = true;
		message = '';
		requestError = '';
		try {
			items = (await read(api)) as Item[];
			if (admin) {
				try {
					requests = (await read(api + '?requests')) as InventoryRequest[];
				} catch {
					requestError = 'Could not load requests. Try Refresh.';
				}
			}
		} catch {
			message = 'Could not load inventory. Try Refresh.';
		} finally {
			loading = false;
		}
	}
	onMount(() => {
		void refresh();
	});

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (saving || loading) return;
		const form = new FormData(event.currentTarget as HTMLFormElement);
		saving = true;
		message = '';
		try {
			const response = await fetch(api, { method: 'POST', body: form });
			const result = (await response.json()) as { saved?: boolean; message?: string };
			if (!response.ok || !result.saved) {
				message = result.message || 'Could not confirm the update.';
				return;
			}
			if (form.get('action') === 'link') {
				const row = requests.find((r) => r.id === form.get('request'));
				if (row) row.itemId = String(form.get('id'));
				editing = '';
			} else {
				const item = items.find((i) => i.id === form.get('id'))!;
				if (form.get('action') === 'quantity') {
					item.quantity = Number(form.get('quantity'));
					item.inStock = item.quantity > 0;
				} else item.condition = String(form.get('condition'));
			}
			message = 'Saved.';
		} catch {
			message = 'Could not confirm the update. Refresh before retrying.';
		} finally {
			saving = false;
		}
	}
</script>

<section class="inventory" aria-labelledby="inventory-title">
	<header>
		<h2 id="inventory-title">Inventory</h2>
		<button disabled={loading || saving} onclick={refresh}>Refresh</button>
	</header>
	<p role="status">{loading ? 'Loading inventory…' : saving ? 'Saving…' : message}</p>
	{#if admin}
		<details>
			<summary>Repair & restock requests ({requests.length})</summary>
			{#if requestError}<p>{requestError}</p>{/if}
			{#each requests as request (request.id)}
				<article>
					<strong>{request.type} · {request.date}</strong>
					<p>{request.description}</p>
					<p>
						{items.find((item) => item.id === request.itemId)?.name ||
							(request.itemId ? 'Item unavailable' : 'No linked item')}
					</p>
					<button
						disabled={saving}
						onclick={() => (editing = editing === request.id ? '' : request.id)}
						>{editing === request.id ? 'Cancel' : 'Edit item link'}</button
					>
					{#if editing === request.id}
						<form onsubmit={save}>
							<input type="hidden" name="action" value="link" />
							<input type="hidden" name="request" value={request.id} />
							<input type="hidden" name="previous" value={request.itemId} />
							<InventoryPicker {items} selected={request.itemId} />
							<button disabled={saving || loading}>Save link</button>
						</form>
					{/if}
				</article>
			{/each}
		</details>
	{/if}
	{#if active}
		<header>
			<h3>{active.name}</h3>
			<button disabled={saving} onclick={() => (selected = '')}>Back to catalog</button>
		</header>
		<p>{[active.location, ...active.category].filter(Boolean).join(' · ')}</p>
		<p>{active.description}</p>
		<div class="photos">
			{#each active.images as image, i (i)}<img
					loading="lazy"
					src={photo(image)}
					alt={active.name}
				/>{/each}
		</div>
		{#if admin}
			<div class="grid">
				<form onsubmit={save}>
					<input type="hidden" name="action" value="quantity" />
					<input type="hidden" name="id" value={active.id} />
					<input type="hidden" name="previous" value={active.quantity ?? ''} />
					<label
						>Quantity<input
							type="number"
							name="quantity"
							min="0"
							step="1"
							value={active.quantity ?? ''}
							placeholder="Uncounted"
							required
						/></label
					>
					<button disabled={loading || saving}>Save quantity</button>
				</form>
				<form onsubmit={save}>
					<input type="hidden" name="action" value="condition" />
					<input type="hidden" name="id" value={active.id} />
					<input type="hidden" name="previous" value={active.condition} />
					<label
						>Condition<select name="condition" value={active.condition}
							>{#each conditions as option (option)}<option>{option}</option>{/each}</select
						></label
					>
					<button disabled={loading || saving}>Save condition</button>
				</form>
			</div>
			<h3>Linked requests</h3>
			{#each requests.filter((r) => r.itemId === selected) as request (request.id)}
				<article>
					<strong>{request.date} · {request.type}</strong>
					<p>{request.description}</p>
				</article>
			{:else}<p>{requestError || 'No linked requests.'}</p>{/each}
		{:else}<p>Quantity {active.quantity ?? 'uncounted'} · {active.condition}</p>{/if}
	{:else}
		<input
			type="search"
			aria-label="Search inventory"
			placeholder="Search name, description or ID"
			bind:value={query}
		/>
		<div class="filters">
			<select aria-label="Category" bind:value={category}
				><option value="">All categories</option>{#each categories as option (option)}<option
						>{option}</option
					>{/each}</select
			>
			<select aria-label="Location" bind:value={location}
				><option value="">All locations</option>{#each locations as option (option)}<option
						>{option}</option
					>{/each}</select
			>
			<select aria-label="Stock" bind:value={stock}
				><option value="">All stock</option><option value="in">In stock</option><option value="out"
					>Out of stock</option
				></select
			>
			<select aria-label="Condition" bind:value={condition}
				><option value="">All conditions</option>{#each conditions as option (option)}<option
						>{option}</option
					>{/each}</select
			>
		</div>
		<p>{matches.length} items</p>
		<div class="grid">
			{#each matches.slice(0, limit) as item (item.id)}
				<button
					class="item"
					onclick={() => {
						selected = item.id;
						message = '';
						document.getElementById('inventory-title')?.scrollIntoView();
					}}
				>
					{#if item.image}<img loading="lazy" src={photo(item.image)} alt="" />{/if}
					<span
						><strong>{item.name}</strong><small>{item.location}</small><small
							>Qty {item.quantity ?? 'uncounted'} · {item.condition}</small
						></span
					>
				</button>
			{/each}
		</div>
		{#if matches.length > limit}<button onclick={() => (limit += 30)}>Show more items</button>{/if}
	{/if}
</section>

<style>
	.inventory,
	form,
	label {
		display: grid;
		gap: 0.75rem;
		min-width: 0;
		grid-template-columns: minmax(0, 1fr);
	}
	.inventory {
		background: #fffdf8;
		border: 1px solid #c9d5cb;
		border-radius: 1rem;
		padding: clamp(1rem, 3vw, 1.6rem);
		overflow-wrap: anywhere;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
	}
	h2,
	h3,
	p {
		margin: 0;
		max-width: none;
		white-space: pre-line;
	}
	h2 {
		font-size: 1.45rem;
		scroll-margin-top: 7rem;
	}
	h3 {
		font-size: 1.15rem;
	}
	p:empty {
		display: none;
	}
	input,
	select,
	button {
		min-width: 0;
		font: inherit;
		border: 1px solid #a9bcb0;
		border-radius: 0.55rem;
		padding: 0.65rem;
	}
	button,
	summary {
		cursor: pointer;
		font-weight: 700;
	}
	button {
		background: #194639;
		color: white;
		font-size: 0.85rem;
	}
	.grid,
	.filters {
		display: grid;
		gap: 0.65rem;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
	}
	.filters {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
	}
	.item {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		background: white;
		color: #194639;
		text-align: left;
	}
	.item:hover {
		background: #edf3ec;
	}
	.item img {
		width: 3.5rem;
		height: 3.5rem;
		object-fit: contain;
	}
	small {
		display: block;
		font-weight: 500;
		margin-top: 0.25rem;
	}
	.photos {
		display: flex;
		overflow: auto;
		gap: 0.5rem;
	}
	.photos img {
		width: min(100%, 16rem);
		height: 12rem;
		object-fit: contain;
		flex: none;
	}
	article,
	details {
		padding: 0.8rem;
		border: 1px solid #d8d1c5;
		border-radius: 0.65rem;
	}
	article {
		margin-top: 0.6rem;
	}
	article p,
	article form {
		margin-block: 0.5rem;
	}
</style>
