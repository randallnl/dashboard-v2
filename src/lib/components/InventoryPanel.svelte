<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { resolve } from '$app/paths';
	import InventoryPicker from './InventoryPicker.svelte';
	import {
		conditions,
		requestStatuses,
		toolRequest,
		type InventoryItem,
		type InventoryRequest
	} from '$lib/inventory';
	let {
		admin,
		kiosk,
		staffEdit = false
	}: { admin: boolean; kiosk?: 'station' | 'guest'; staffEdit?: boolean } = $props();
	type Item = InventoryItem & { condition: string };
	const api = $derived(resolve('/api/inventory') + (kiosk ? '?kiosk' : ''));
	let items = $state<Item[]>([]);
	let requests = $state<InventoryRequest[]>([]);
	let query = $state('');
	let category = $state('');
	let condition = $state('');
	let stock = $state('');
	let location = $state('');
	let limit = $state(30);
	let selected = $state('');
	let editDetails = $state(false);
	let requestView = $state('Open');
	const railEntries = $derived(
		requests.filter((row) => (row.tracking?.status ?? 'Open') === requestView)
	);
	let recentLimit = $state(5);
	let scrollY = 0;
	let origin = '';
	let railScroll = 0;
	async function openItem(id: string, button: HTMLElement) {
		scrollY = window.scrollY;
		origin = button.id;
		railScroll = document.getElementById('inventory-activity')?.scrollTop ?? 0;
		selected = id;
		message = '';
		editing = '';
		await tick();
		document.getElementById('inventory-title')?.focus();
		document.getElementById('inventory-title')?.scrollIntoView();
	}
	async function back() {
		const id = origin;
		selected = '';
		editDetails = false;
		message = '';
		await tick();
		(document.getElementById(id || '') ?? document.getElementById('inventory-title'))?.focus({
			preventScroll: true
		});
		document.getElementById('inventory-activity')?.scrollTo(0, railScroll);
		window.scrollTo(0, scrollY);
	}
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
				[item.name, item.id, item.description, item.location, ...item.category]
					.join(' ')
					.toLowerCase()
					.includes(query.trim().toLowerCase())
		)
	);
	const active = $derived(items.find((item) => item.id === selected));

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
			if (kiosk) return;
			try {
				requests = (await read(
					api + (admin ? '?requests' : '?announcements')
				)) as InventoryRequest[];
			} catch {
				requestError = 'Could not load recent activity. Try Refresh.';
			}
		} catch {
			message = 'Could not load inventory. Try Refresh.';
		} finally {
			loading = false;
		}
	}
	function clearFilters() {
		query = category = condition = stock = location = '';
		limit = 30;
	}
	let token = $state('');
	let expires = 0;
	let unlocking = $state(false);
	let generation = $state(0);
	function lock() {
		token = '';
		editDetails = false;
		generation++;
	}
	async function unlock(event: SubmitEvent) {
		event.preventDefault();
		if (unlocking) return;
		const form = event.currentTarget as HTMLFormElement;
		const code = String(new FormData(form).get('code'));
		form.reset();
		const attempt = generation;
		const start = Date.now();
		unlocking = true;
		message = '';
		try {
			const response = await fetch(api, {
				method: 'POST',
				redirect: 'error',
				headers: { 'x-inventory-code': code },
				body: new URLSearchParams({ action: 'unlock' })
			});
			const result = (await response.json()) as { token?: string; lifetime: number };
			if (attempt !== generation) return;
			if (!response.ok || !result.token) throw new Error();
			expires = start + result.lifetime;
			token = result.token;
		} catch {
			message = 'Could not unlock editing. Check the staff code and connection.';
		} finally {
			unlocking = false;
		}
	}
	onMount(() => {
		void refresh();
		if (!kiosk) return;
		let last = Date.now();
		window.addEventListener('pagehide', lock);
		const touch = () => {
			if (!saving && (Date.now() - last >= 180000 || (token && Date.now() >= expires))) lock();
			last = Date.now();
		};
		const events = ['pointerdown', 'keydown', 'input', 'scroll'];
		for (const event of events) window.addEventListener(event, touch, true);
		const timer = setInterval(() => {
			if (saving) {
				touch();
				return;
			}
			if (token && Date.now() >= expires) {
				lock();
				message = 'Staff session expired.';
			}
			if (Date.now() - last < 180000) return;
			touch();
			if (kiosk === 'guest') {
				window.location.replace(resolve('/kiosk'));
				return;
			}
			selected = '';
			editDetails = false;
			clearFilters();
			window.scrollTo(0, 0);
			if (!loading) void refresh();
		}, 5000);
		return () => {
			window.removeEventListener('pagehide', lock);
			clearInterval(timer);
			for (const event of events) window.removeEventListener(event, touch, true);
		};
	});

	async function post(form: FormData) {
		const response = await fetch(api, {
			method: 'POST',
			body: form,
			redirect: 'error',
			headers: kiosk ? { 'x-inventory-session': token } : undefined
		});
		if (kiosk && response.status === 403) lock();
		const result = (await response.json()) as {
			saved?: boolean;
			message?: string;
			tracking?: InventoryRequest['tracking'];
		};
		if (!response.ok || !result.saved)
			throw new Error(result.message || 'Could not confirm the update. Refresh before retrying.');
		return result;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (saving || loading) return;
		const form = new FormData(event.currentTarget as HTMLFormElement);
		saving = true;
		message = '';
		let detailsSaved = false;
		try {
			if (form.get('action') === 'track') {
				const row = requests.find((r) => r.id === form.get('request'))!;
				const result = await post(form);
				if (!result.tracking) throw new Error('Refresh to confirm the request update.');
				row.tracking = result.tracking;
				message = 'Request saved · ' + row.tracking.status;
				return;
			} else if (form.get('action') === 'link') {
				await post(form);
				const row = requests.find((r) => r.id === form.get('request'));
				if (row) row.itemId = String(form.get('id'));
				editing = '';
			} else if (active) {
				const item = active;
				const keys = ['name', 'location', 'description', 'quantity'] as const;
				for (const key of keys) form.set('previous-' + key, String(item[key] ?? ''));
				if (keys.some((key) => String(form.get(key)).trim() !== String(item[key] ?? ''))) {
					await post(form);
					detailsSaved = true;
					item.name = String(form.get('name')).trim();
					item.location = String(form.get('location')).trim();
					item.description = String(form.get('description')).trim();
					item.quantity = form.get('quantity') ? Number(form.get('quantity')) : null;
					item.inStock = item.quantity === null || item.quantity > 0;
					items.sort((a, b) => a.name.localeCompare(b.name));
				}
				if (form.get('condition') !== item.condition) {
					form.set('action', 'condition');
					form.set('previous', item.condition);
					await post(form);
					item.condition = String(form.get('condition'));
				}
				editDetails = false;
			}
			message = 'Saved.';
		} catch (cause) {
			message =
				(detailsSaved ? 'Catalog details saved. Condition update unconfirmed. ' : '') +
				(cause instanceof Error ? cause.message : 'Refresh before retrying.');
		} finally {
			saving = false;
		}
	}
</script>

{#snippet manage(request: InventoryRequest)}
	{#if admin && request.tracking}
		{@const state = request.tracking}
		<details class="tracking">
			<summary>{state.status} · Manage request ({state.notes.length} notes)</summary>
			{#each state.notes as note, index (index)}
				<p>{note.text}</p>
				<small>{note.author} · {new Date(note.date).toLocaleString()}</small>
			{/each}
			{#key state.version}
				<form onsubmit={save}>
					<input type="hidden" name="action" value="track" />
					<input type="hidden" name="request" value={request.id} />
					<input type="hidden" name="version" value={state.version} />
					<label
						>Status<select name="status" value={state.status} disabled={saving}>
							{#each requestStatuses as status (status)}<option>{status}</option>{/each}
						</select></label
					>
					<label
						>Add admin note<textarea name="note" maxlength="4000" rows="3" disabled={saving}
						></textarea></label
					>
					<button disabled={loading || saving}>Save request</button>
				</form>
			{/key}
		</details>
	{/if}
{/snippet}

<div
	class="inventory-layout"
	class:station={!!kiosk}
	class:colab-schedule-layout={!active && !kiosk}
>
	{#if !active && !kiosk}
		<aside id="inventory-activity" class="colab-events-rail recent" aria-label="Inventory activity">
			<h3>{admin ? 'Recent requests & new tools' : 'New tool announcements'}</h3>
			{#if requestError}<p>{requestError}</p>{/if}
			{#if admin}
				<select
					class="request-filter"
					aria-label="Inventory activity view"
					bind:value={requestView}
					onchange={() => (recentLimit = 5)}
					disabled={saving}
				>
					<option value="Open">Active feed</option>
					<option value="Completed">Completed requests</option>
					<option value="Archived">Archived requests</option>
				</select>
			{/if}
			{#each railEntries.slice(0, recentLimit) as request (request.id)}
				{@const linked = items.find((item) => item.id === request.itemId)}
				<article>
					<strong>{request.type === toolRequest ? 'Repair & restock' : request.type}</strong>
					<small>{request.date}</small>
					{#if request.description.length > 150}
						<details>
							<summary>{request.description.slice(0, 120)}…</summary>
							<p>{request.description}</p>
						</details>
					{:else}<p>{request.description}</p>{/if}
					{#if linked}
						<button
							class="text-link"
							id={'request-' + request.id}
							disabled={saving}
							onclick={(event) => openItem(linked.id, event.currentTarget)}>{linked.name} →</button
						>
					{/if}
					{#if admin}
						<button
							class="text-link"
							disabled={saving}
							onclick={() => (editing = editing === request.id ? '' : request.id)}
							>{editing === request.id ? 'Cancel' : linked ? 'Edit item link' : 'Link item'}</button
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
					{/if}
					{@render manage(request)}
				</article>
			{:else}
				{#if !requestError}<p>{loading ? 'Loading…' : 'No recent activity.'}</p>{/if}
			{/each}
			{#if railEntries.length > recentLimit}<button onclick={() => (recentLimit += 5)}
					>Show older</button
				>{/if}
		</aside>
	{/if}
	<section class="inventory" aria-labelledby="inventory-title">
		{#if staffEdit && kiosk === 'station'}
			{#if token}
				<header>
					<strong>Editing unlocked</strong><button disabled={saving} onclick={lock}>Lock now</button
					>
				</header>
				<small>Locks after 3 idle minutes or 30 minutes total. Locking clears unsaved edits.</small>
			{:else}
				{#key generation}
					<details>
						<summary>Unlock staff editing</summary>
						<form method="post" onsubmit={unlock} autocomplete="off">
							<label
								>Inventory staff code<input
									name="code"
									type="password"
									required
									autocomplete="off"
								/></label
							>
							<button disabled={unlocking}>{unlocking ? 'Checking…' : 'Unlock editing'}</button>
						</form>
					</details>
				{/key}
			{/if}
		{/if}
		<header>
			{#if active}
				<nav id="inventory-title" tabindex="-1" aria-label="Breadcrumb">
					<button class="text-link" disabled={saving} onclick={back}>Inventory</button>
					<span aria-hidden="true"> / </span><span aria-current="page">{active.name}</span>
				</nav>
			{:else}<h2 id="inventory-title" tabindex="-1">
					{kiosk ? 'Find tools & materials' : 'Inventory'}
				</h2>{/if}
			<button disabled={loading || saving || editDetails} onclick={refresh}>Refresh</button>
		</header>
		<p role="status">{loading ? 'Loading inventory…' : saving ? 'Saving…' : message}</p>
		{#if active}
			<header>
				<h2>{active.name}</h2>
				{#if (admin || (staffEdit && token)) && !editDetails}<button
						disabled={loading}
						onclick={() => {
							message = '';
							editDetails = true;
						}}>Edit details</button
					>{/if}
			</header>
			{#if (admin || (staffEdit && token)) && editDetails}
				<form onsubmit={save}>
					<input type="hidden" name="action" value="details" />
					<input type="hidden" name="id" value={active.id} />
					<fieldset disabled={saving}>
						<label>Name<input name="name" value={active.name} required maxlength="255" /></label>
						<label
							>Location<input
								name="location"
								list="inventory-locations"
								value={active.location}
								maxlength="255"
							/></label
						>
						<datalist id="inventory-locations"
							>{#each locations as place (place)}<option value={place}></option>{/each}</datalist
						>
						<label
							>Description<textarea
								name="description"
								rows="4"
								maxlength="10000"
								value={active.description}></textarea></label
						>
						<div class="grid">
							<label
								>Quantity<input
									type="number"
									name="quantity"
									min="0"
									step="1"
									placeholder="Uncounted"
									required={active.quantity !== null}
									value={active.quantity ?? ''}
								/></label
							>
							<label
								>Condition<select name="condition" value={active.condition}
									>{#each conditions as option (option)}<option>{option}</option>{/each}</select
								></label
							>
						</div>
						<div>
							{#if kiosk}<p>Unsaved edits clear after 3 minutes of inactivity.</p>{/if}
							<button type="submit">Save changes</button>
							<button
								type="button"
								class="text-link"
								onclick={() => {
									editDetails = false;
									message = '';
								}}>Cancel</button
							>
						</div>
					</fieldset>
				</form>
			{:else}
				{#if kiosk}<strong class="place">{active.location || 'Location not recorded'}</strong>
					<p>{active.category.join(' · ')}</p>
				{:else}<p>{[active.location, ...active.category].filter(Boolean).join(' · ')}</p>{/if}
				<p>Quantity {active.quantity ?? 'uncounted'} · {active.condition}</p>
				<p>{active.description}</p>
			{/if}
			<div class="photos">
				{#each active.images as image, i (i)}<img
						loading="lazy"
						src={image}
						alt={active.name}
					/>{/each}
			</div>
			{#if admin}
				<h3>Linked activity</h3>
				{#each requests.filter((r) => r.itemId === selected) as request (request.id)}
					<article>
						<strong>{request.date} · {request.type}</strong>
						<p>{request.description}</p>
						{@render manage(request)}
					</article>
				{:else}<p>{requestError || 'No linked activity.'}</p>{/each}
			{/if}
		{:else}
			<input
				type="search"
				aria-label="Search inventory"
				placeholder="Search item, category, location or ID"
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
					><option value="">All stock</option><option value="in">In stock</option><option
						value="out">Out of stock</option
					></select
				>
				<select aria-label="Condition" bind:value={condition}
					><option value="">All conditions</option>{#each conditions as option (option)}<option
							>{option}</option
						>{/each}</select
				>
			</div>
			{#if kiosk}<header>
					<p aria-live="polite">{matches.length} items</p>
					<button onclick={clearFilters}>Clear search & filters</button>
				</header>
				{#if !loading && !matches.length && !message}<p>
						No matching items. Try another name or clear the filters.
					</p>{/if}
			{:else}<p>{matches.length} items</p>{/if}
			<div class="grid">
				{#each matches.slice(0, limit) as item (item.id)}
					<button
						class="item"
						id={'item-' + item.id}
						disabled={saving}
						onclick={(event) => openItem(item.id, event.currentTarget)}
					>
						{#if item.image}<img loading="lazy" src={item.image} alt="" />{/if}
						<span
							><strong>{item.name}</strong><small class:place={!!kiosk}
								>{item.location || (kiosk ? 'Location not recorded' : '')}</small
							><small>Qty {item.quantity ?? 'uncounted'} · {item.condition}</small></span
						>
					</button>
				{/each}
			</div>
			{#if matches.length > limit}<button onclick={() => (limit += 30)}>Show more items</button
				>{/if}
		{/if}
	</section>
	{#if !active && !kiosk}
		<aside class="intake" aria-label="Inventory intake">
			<a
				href="https://forms.monday.com/forms/809ecdd5e6de6af91f438494fa69386e?r=use1"
				target="_blank"
				rel="noopener noreferrer"
				aria-label="New Item intake form (opens in a new tab)">New Item intake form ↗</a
			>
		</aside>
	{/if}
</div>

<style>
	.station {
		overflow-wrap: anywhere;
	}
	.station :is(button, select, input) {
		font-size: 1rem;
		min-height: 3rem;
	}
	.station input[type='search'] {
		font-size: 1.2rem;
		padding: 1rem;
	}
	.station .item {
		padding: 1rem;
		min-height: 8rem;
	}
	.station .place {
		display: block;
		width: fit-content;
		background: #def1e4;
		color: #174637;
		border-radius: 0.5rem;
		padding: 0.4rem 0.65rem;
		font-size: 1rem;
		font-weight: 750;
	}
	.station strong.place {
		font-size: 1.35rem;
	}
	.station .item img {
		width: 4.5rem;
		height: 4.5rem;
	}

	.intake {
		grid-row: 1;
		min-width: 0;
	}
	.intake a {
		display: block;
		padding: 1rem;
		border-radius: 0.8rem;
		background: #194639;
		color: white;
		font-weight: 700;
		font-size: 0.9rem;
		text-align: center;
	}
	.intake a:hover {
		background: #2a5c4b;
	}
	@media (min-width: 1100px) {
		.intake {
			grid-column: 1;
			position: sticky;
			top: 6rem;
		}
	}
	.request-filter {
		width: 100%;
		margin-top: 0.65rem;
	}
	.tracking {
		margin-top: 0.6rem;
	}
	.tracking small {
		margin-bottom: 0.8rem;
		color: #536159;
	}
	.recent {
		overflow-wrap: anywhere;
		font-size: 0.82rem;
		align-self: start;
	}
	.recent h3 {
		font-size: 1rem;
	}
	.recent article {
		background: white;
		padding: 0.65rem;
	}
	.recent details {
		padding: 0;
		border: none;
		margin: 0.5rem 0;
	}
	.recent .text-link {
		display: block;
		width: 100%;
		overflow-wrap: anywhere;
	}
	.text-link {
		color: #194639;
		background: transparent;
		border: none;
		padding: 0.3rem 0;
		text-align: left;
		text-decoration: underline;
	}
	nav {
		font-size: 0.85rem;
		scroll-margin-top: 7rem;
	}
	fieldset {
		display: grid;
		min-width: 0;
		gap: 0.8rem;
		border: none;
		margin: 0;
		padding: 0;
	}
	textarea {
		resize: vertical;
	}
	@media (min-width: 1100px) {
		.recent {
			grid-area: 1 / 3;
			max-height: calc(100vh - 8rem);
			overflow: auto;
			top: 6rem;
		}
	}
	@media (max-width: 1099px) {
		.recent {
			position: static;
			max-height: 18rem;
			overflow: auto;
		}
	}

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
	textarea,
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
