<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		RETAIL_INBOX,
		RETAIL_STEPS,
		type RetailOrder,
		type RetailWorkInstruction
	} from '$lib/retail/orders';
	let {
		canProcess,
		canManage,
		readOnly
	}: { canProcess: boolean; canManage: boolean; readOnly: boolean } = $props();
	let orders = $state<RetailOrder[]>([]);
	let instructions = $state<Record<string, RetailWorkInstruction[]>>({});
	let loading = $state(true);
	let busy = $state(false);
	let error = $state('');
	let message = $state('');
	let title = $state('');
	let orderNumber = $state('');
	let notes = $state('');
	let showCompleted = $state(false);
	const completed = (order: RetailOrder) => RETAIL_STEPS.every((step) => order.steps[step.id]);
	const visible = $derived(orders.filter((order) => showCompleted || !completed(order)));
	const vendorGroups = $derived.by(() => {
		const groups: Array<{ key: string; name: string; orders: RetailOrder[] }> = [];
		for (const order of visible) {
			const name = order.brand.trim() || 'Unassigned vendor';
			const key = order.vendor_key || name.toLocaleLowerCase('en-US');
			const group = groups.find((candidate) => candidate.key === key) ?? {
				key,
				name,
				orders: []
			};
			if (!groups.includes(group)) groups.push(group);
			group.orders.push(order);
		}
		return groups.sort((left, right) => left.name.localeCompare(right.name));
	});
	async function request(body?: Record<string, unknown>) {
		error = '';
		message = '';
		busy = true;
		try {
			const response = await fetch(
				resolve('/api/admin/retail'),
				body
					? {
							method: 'POST',
							headers: { 'content-type': 'application/json' },
							body: JSON.stringify(body)
						}
					: {}
			);
			const data = (await response.json()) as {
				orders: RetailOrder[];
				instructions: RetailWorkInstruction[];
				message?: string;
			};
			if (!response.ok) throw new Error(data.message || 'Unable to load retail orders.');
			orders = data.orders;
			instructions = (data.instructions ?? []).reduce<Record<string, RetailWorkInstruction[]>>(
				(grouped, instruction) => {
					(grouped[instruction.stepId] ??= []).push(instruction);
					return grouped;
				},
				{}
			);
			message = data.message ?? '';
			return true;
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Unable to save changes. Try again.';
			return false;
		} finally {
			busy = false;
			loading = false;
		}
	}
	onMount(() => {
		if (canProcess) void request();
	});
	async function create(event: SubmitEvent) {
		event.preventDefault();
		if (await request({ action: 'create', title, orderNumber, notes })) {
			title = '';
			orderNumber = '';
			notes = '';
		}
	}
	async function remove(order: RetailOrder) {
		if (
			!window.confirm(
				`Remove “${order.brand || order.title}” from retail tracking? This removes its checklist and product details from the dashboard, but does not delete any Drive or QuickBooks receipt.`
			)
		)
			return;
		await request({ action: 'delete', id: order.id });
	}
	async function removeProduct(order: RetailOrder, position: number, name: string) {
		if (
			!window.confirm(
				`Remove “${name}” from this retail intake? You can re-import it from Shopify later if needed.`
			)
		)
			return;
		await request({ action: 'remove-product', id: order.id, position });
	}
	async function update(event: SubmitEvent, order: RetailOrder) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		const values = new FormData(form);
		await request({
			action: 'update',
			id: order.id,
			title: String(values.get('title') ?? ''),
			brand: String(values.get('brand') ?? ''),
			notes: String(values.get('notes') ?? '')
		});
	}
	function sourceLabel(order: RetailOrder): string {
		if (order.source === 'shopify') return 'Shopify product intake';
		if (order.source === 'manual') return 'Manual retail intake';
		return order.order_number ? `Faire order #${order.order_number}` : 'Faire order';
	}
</script>

<div class="retail-panel">
	<header>
		<p class="eyebrow">CoLab retail</p>
		<h2>From order to shelf</h2>
		<p>Track Faire wholesale orders and the steps that get products ready to sell.</p>
		<a href="https://portal.queerlective.com/login" target="_blank" rel="noreferrer"
			>Manage member retail ↗</a
		>
	</header>
	{#if canProcess}
		{#if readOnly}<p class="muted">
				Checklist updates are disabled while viewing another member’s dashboard.
			</p>{/if}
		{#if error}<p role="alert" class="retail-error">
				{error} <button onclick={() => request()} disabled={busy}>Retry loading</button>
			</p>{/if}
		{#if canManage}
			<div class="retail-tools">
				<details class="retail-card">
					<summary>Add a Faire order</summary>
					<form onsubmit={create}>
						<label
							>Brand / order title<input
								bind:value={title}
								maxlength="200"
								required
								placeholder="Brand name · November restock"
							/></label
						>
						<label
							>Faire order number<input
								bind:value={orderNumber}
								maxlength="80"
								pattern="[A-Za-z0-9-]+"
								required
							/></label
						>
						<label
							>Products, quantities, or receiving notes<textarea
								bind:value={notes}
								maxlength="20000"
								rows="4"></textarea></label
						>
						<button disabled={busy}>Create order &amp; checklist</button>
						<small>An existing Faire order number keeps its original record and progress.</small>
					</form>
				</details>
				<article class="retail-card">
					<h3>Forward Faire emails</h3>
					<p>
						Forward one order confirmation per email to <strong>{RETAIL_INBOX}</strong> to create its
						checklist.
					</p>
					<p class="muted">
						This dedicated inbox routes directly to the dashboard email receiver. Email text is
						saved for reference; attachments are not imported.
					</p>
					<small>Inventory updates remain manual checklist steps.</small>
				</article>
				<article class="retail-card shopify-sync-card">
					<h3>New Shopify products</h3>
					<p>
						Bring products added by vendor apps into the same retail checklist. They are grouped by
						vendor, and matching Faire email items are linked instead of duplicated.
					</p>
					<button type="button" disabled={busy} onclick={() => request({ action: 'sync-shopify' })}
						>{busy ? 'Syncing Shopify…' : 'Sync new Shopify products'}</button
					>
					<small
						>Repeat syncs are safe. You can edit a vendor batch or remove an incorrect item.</small
					>
				</article>
			</div>
		{/if}
		{#if message}<p class="retail-message" role="status">{message}</p>{/if}
		<div class="retail-list-heading">
			<h3>
				Retail intake tasks <span>({orders.filter((order) => !completed(order)).length} open)</span>
			</h3>
			<label class="check"
				><input type="checkbox" bind:checked={showCompleted} /> Show completed</label
			>
		</div>
		{#if loading}<p role="status">Loading wholesale orders…</p>
		{:else if !visible.length && !error}<div class="retail-card">
				<h3>
					{orders.length
						? 'All orders are ready for the shelf'
						: 'Your wholesale orders start here'}
				</h3>
				{#if canManage}<p>Add a Faire order to create the receiving and inventory checklist.</p>
				{:else}<p>There are no orders waiting for processing.</p>{/if}
			</div>{/if}
		{#each vendorGroups as group (group.key)}
			<section class="vendor-group" aria-label={`${group.name} retail intake`}>
				<div class="vendor-heading">
					<h3>{group.name}</h3>
					<small>{group.orders.length} intake{group.orders.length === 1 ? '' : 's'}</small>
				</div>
				{#each group.orders as order (order.id)}
					<article class="retail-card">
						<div class="retail-list-heading">
							<div>
								<h4>{sourceLabel(order)}</h4>
								{#if order.item_count || order.total}
									<p class="order-summary">
										{#if order.item_count}{order.item_count} item{order.item_count === 1
												? ''
												: 's'}{/if}
										{#if order.item_count && order.total}
											·
										{/if}{order.total}
									</p>
								{/if}
							</div>
							<span
								>{RETAIL_STEPS.filter((step) => order.steps[step.id]).length} / {RETAIL_STEPS.length}
								complete</span
							>
						</div>
						{#if canManage}<button
								class="remove-order"
								type="button"
								disabled={busy}
								onclick={() => remove(order)}>Remove tracking entry</button
							>
						{/if}
						<p class="muted">Added {new Date(order.created_at).toLocaleDateString()}</p>
						{#if order.products.length}
							<div class="product-grid" aria-label={`Products in ${group.name}`}>
								{#each order.products as product (`${product.position}-${product.name}`)}
									<article class="product-card">
										{#if product.thumbnail_url}
											<img
												src={product.thumbnail_url}
												alt={product.name}
												loading="lazy"
												referrerpolicy="no-referrer"
											/>
										{:else}
											<div class="product-placeholder" aria-hidden="true">✦</div>
										{/if}
										<strong>{product.name}</strong>
										<small>
											{product.unit_price || 'Price to confirm'}
											{#if product.quantity}
												· Qty: {product.quantity}{:else if product.source === 'shopify'}
												· Qty to confirm{/if}
										</small>
										{#if canManage && typeof product.position === 'number'}
											<button
												class="remove-product"
												type="button"
												disabled={busy}
												onclick={() => removeProduct(order, product.position!, product.name)}
												>Remove item</button
											>
										{/if}
									</article>
								{/each}
							</div>
						{/if}
						<div class="steps">
							{#each RETAIL_STEPS as step (step.id)}
								{@const stepInstructions = instructions[step.id] ?? []}
								<div class="retail-step">
									<label class="check"
										><input
											type="checkbox"
											checked={Boolean(order.steps[step.id])}
											disabled={busy || readOnly}
											onchange={(event) => {
												const complete = event.currentTarget.checked;
												event.currentTarget.checked = Boolean(order.steps[step.id]);
												void request({ action: 'step', id: order.id, step: step.id, complete });
											}}
										/><span>{step.label}</span>{#if order.steps[step.id]}<small
												>{new Date(order.steps[step.id]).toLocaleDateString()}</small
											>{/if}</label
									>
									<div class="retail-step-actions">
										{#each stepInstructions as instruction (instruction.id)}
											<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
											<a href={instruction.url} target="_blank" rel="noreferrer"
												>{instruction.label || 'Work instructions'} ↗</a
											>
										{/each}
									</div>
								</div>
							{/each}
						</div>
						{#if canManage}<details>
								<summary>Adjust this intake</summary>
								<form onsubmit={(event) => update(event, order)}>
									<label
										>Intake title<input
											name="title"
											value={order.title}
											maxlength="200"
											required
										/></label
									>
									<label
										>Vendor / group<input
											name="brand"
											value={order.brand}
											maxlength="200"
											placeholder="Unassigned vendor"
										/></label
									>
									<label
										>Notes<textarea name="notes" rows="4" maxlength="20000">{order.notes}</textarea
										></label
									>
									<button disabled={busy}>Save changes</button>
								</form>
							</details>
							{#if order.notes}<details>
									<summary
										>{order.source === 'faire'
											? 'Order notes / original email'
											: 'Import notes'}</summary
									>
									<pre>{order.notes}</pre>
								</details>{/if}{/if}
					</article>
				{/each}
			</section>
		{/each}
	{:else}
		<div class="retail-card">
			<p>
				Retail checklists are available to CoLab members, key holders, and administrators in their
				own accounts. Use the member retail portal above to manage your artist retail.
			</p>
		</div>
	{/if}
</div>

<style>
	.retail-panel {
		display: grid;
		gap: 1.25rem;
	}
	.retail-panel header p {
		margin-block: 0.5rem;
	}
	.retail-tools {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 1rem;
		align-items: start;
	}
	.retail-card {
		padding: 1.25rem;
		border: 1px solid #d9ddd5;
		border-radius: 16px;
		background: #fff;
	}
	summary {
		cursor: pointer;
		font-weight: 650;
	}
	form,
	.steps {
		display: grid;
		gap: 0.85rem;
		margin-block: 1rem;
	}
	label {
		display: grid;
		gap: 0.35rem;
	}
	input:not([type='checkbox']),
	textarea {
		width: 100%;
		box-sizing: border-box;
		padding: 0.65rem;
		border: 1px solid #aeb8ab;
		border-radius: 7px;
	}
	.check {
		display: flex;
		gap: 0.65rem;
		align-items: center;
	}
	.check input {
		flex-shrink: 0;
	}
	.check small {
		margin-left: auto;
	}
	.retail-step {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.6rem 0.7rem;
		border: 1px solid #e1e5dd;
		border-radius: 9px;
		background: #fbfcf9;
	}
	.retail-step .check {
		min-width: 0;
		flex: 1;
	}
	.retail-step .check span {
		min-width: 0;
	}
	.retail-step-actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.45rem;
	}
	.retail-step-actions a {
		padding: 0;
		color: #244f38;
		font: inherit;
		font-size: 0.78rem;
		font-weight: 650;
		text-decoration: underline;
		text-decoration-thickness: 1px;
		text-underline-offset: 0.18em;
	}
	.retail-list-heading {
		display: flex;
		gap: 1rem;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
	}
	h3 {
		margin: 0;
	}
	h4 {
		margin: 0;
		font-size: 1rem;
	}
	.vendor-group {
		display: grid;
		gap: 0.75rem;
		padding: 1rem;
		border: 1px solid #c9d2c4;
		border-radius: 18px;
		background: #f4f7f1;
	}
	.vendor-heading {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		padding-inline: 0.25rem;
	}
	h3 span,
	.muted,
	small {
		color: #596351;
	}
	.order-summary {
		margin: 0.25rem 0 0;
		color: #596351;
		font-size: 0.9rem;
	}
	.product-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
		gap: 0.65rem;
		margin-top: 1rem;
	}
	.product-card {
		display: grid;
		gap: 0.4rem;
		min-width: 0;
		padding: 0.65rem;
		border: 1px solid #e1e5dd;
		border-radius: 10px;
		background: #fbfcf9;
	}
	.product-card img,
	.product-placeholder {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 7px;
		object-fit: cover;
		background: #edf1e9;
	}
	.product-placeholder {
		display: grid;
		place-items: center;
		color: #83907e;
		font-size: 1.4rem;
	}
	.product-card strong {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-size: 0.83rem;
		line-height: 1.3;
	}
	.product-card small {
		font-size: 0.76rem;
	}
	.remove-order {
		justify-self: start;
		padding: 0;
		border: 0;
		background: transparent;
		color: #9a2020;
		font: inherit;
		font-size: 0.82rem;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	.remove-order:disabled {
		cursor: wait;
		opacity: 0.65;
	}
	.remove-product {
		justify-self: start;
		padding: 0;
		border: 0;
		background: transparent;
		color: #815515;
		font: inherit;
		font-size: 0.72rem;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	.remove-product:disabled {
		cursor: wait;
		opacity: 0.65;
	}
	pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		font: inherit;
		max-height: 24rem;
		overflow-y: auto;
	}
	.retail-error {
		color: #9a2020;
	}
	.retail-message {
		margin: 0;
		padding: 0.75rem 0.9rem;
		border-radius: 9px;
		background: #eaf5e9;
		color: #215d39;
	}
	@media (max-width: 700px) {
		.retail-tools {
			grid-template-columns: 1fr;
		}
		.retail-step {
			align-items: start;
			flex-direction: column;
		}
	}
</style>
