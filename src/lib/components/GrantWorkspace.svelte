<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import { tick } from 'svelte';
	import {
		statuses,
		channels,
		due,
		inProgress,
		grantLink,
		type Application,
		type Outreach
	} from '$lib/grants';
	let { grants, today }: { grants: Application[]; today: string } = $props();
	let search = $state(''),
		status = $state(''),
		filter = $state('All grants'),
		message = $state(''),
		failure = $state('');
	let editing = $state<Application>(),
		contacting = $state(false),
		busy = $state(false);
	let dialog: HTMLDialogElement;
	let revision = $state(0);
	let interactionEdit = $state<Outreach>();
	const money = new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency: 'USD',
		minimumFractionDigits: 0
	});
	function usd(n: number | null) {
		return n === null ? '—' : money.format(n / 100);
	}
	function date(s: string) {
		return s
			? new Date(s + 'T12:00Z').toLocaleDateString('en-US', {
					month: 'short',
					day: 'numeric',
					year: 'numeric',
					timeZone: 'UTC'
				})
			: '—';
	}
	const contacts = $derived(
		grants
			.flatMap((g) => g.history.map((entry) => ({ g, entry })))
			.sort((a, b) => b.entry.contacted_on.localeCompare(a.entry.contacted_on))
	);
	const cards = $derived([
		['All grants', grants.length],
		['In preparation', grants.filter(inProgress).length],
		['Submitted', grants.filter((g) => !g.archived && g.status === 'Submitted').length],
		['Outreach', contacts.length],
		['Follow-ups due', contacts.filter((c) => due(c.entry, today)).length]
	] as const);
	const log = $derived(filter === 'Outreach' || filter === 'Follow-ups due');
	const needle = $derived(search.trim().toLowerCase());
	function matches(g: Application, entries: Outreach[]) {
		return (
			(!status || (status === 'Past grants' ? g.archived : !g.archived && g.status === status)) &&
			[
				g.name,
				g.funder,
				g.owner,
				g.notes,
				...entries.flatMap((e) => [e.contact, e.contact_info, e.notes, e.recorded_by])
			]
				.join(' ')
				.toLowerCase()
				.includes(needle)
		);
	}
	const visible = $derived(
		grants
			.filter(
				(g) =>
					matches(g, g.history) &&
					(filter === 'In preparation'
						? inProgress(g)
						: filter === 'Submitted'
							? g.status === 'Submitted' && !g.archived
							: filter === 'No outreach'
								? g.history.length === 0
								: true)
			)
			.sort(
				(a, b) =>
					Number(a.archived) - Number(b.archived) ||
					statuses.indexOf(a.status) - statuses.indexOf(b.status) ||
					(a.deadline || '9999').localeCompare(b.deadline || '9999') ||
					a.name.localeCompare(b.name)
			)
	);
	const history = $derived(
		contacts
			.filter(
				({ g, entry }) => matches(g, [entry]) && (filter !== 'Follow-ups due' || due(entry, today))
			)
			.sort((a, b) =>
				filter === 'Follow-ups due' ? a.entry.follow_up.localeCompare(b.entry.follow_up) : 0
			)
	);
	function choose(key: string) {
		filter = key;
		status = '';
		search = '';
		message = '';
	}
	async function open(g?: Application, contact = false, entry?: Outreach) {
		interactionEdit = entry;
		revision++;
		editing = g;
		contacting = contact;
		failure = '';
		message = '';
		await tick();
		dialog.showModal();
	}
	const save: SubmitFunction = ({ cancel, formData }) => {
		if (busy) {
			cancel();
			return;
		}
		busy = true;
		failure = '';
		message = '';
		return async ({ result, update }) => {
			try {
				if (result.type === 'success') {
					await update({ reset: false });
					if (dialog.open) dialog.close();
					if (result.data?.grantId && !editing) choose('All grants');
					if (result.data?.grantId && !editing) search = String(formData.get('name') ?? '').trim();
					message = String(result.data?.message ?? 'Saved.');
				} else if (result.type === 'redirect') {
					await update();
				} else
					failure =
						result.type === 'failure'
							? String(result.data?.message ?? 'Check your entry.')
							: 'Unable to save. Try again.';
			} finally {
				busy = false;
			}
		};
	};
	const amountFields = [
		['potential', 'Potential'],
		['requested', 'Requested'],
		['received', 'Received']
	] as const;
	const links = [
		['website', 'Website'],
		['application', 'Application'],
		['agreement', 'Agreement']
	] as const;
</script>

{#snippet interaction(g: Application, entry: Outreach)}
	<div class="interaction">
		<div>
			<strong>{entry.contact}</strong>
			{#if entry.contact_info}
				· {entry.contact_info}{/if}
			<small>{date(entry.contacted_on)} · {entry.channel} · Logged by {entry.recorded_by}</small>
			{#if entry.notes}<p>{entry.notes}</p>{/if}
		</div>
		<button onclick={() => open(g, true, entry)}>Edit outreach</button>
		{#if entry.follow_up}
			<form method="POST" action="?/saveGrant&tab=grants" use:enhance={save}>
				<input type="hidden" name="entry" value={entry.id} /><input
					type="hidden"
					name="id"
					value={g.id}
				/>
				<small class:late={due(entry, today)}
					>{entry.completed ? 'Completed' : 'Follow up'} · {date(entry.follow_up)}</small
				>
				<button disabled={busy} name="intent" value={entry.completed ? 'reopen' : 'complete'}
					>{entry.completed ? 'Reopen' : 'Mark done'}</button
				>
			</form>
		{/if}
	</div>
{/snippet}

<section aria-label="Grant applications">
	<div class="bar">
		<h2>Grant applications</h2>
		<button class="primary" onclick={() => open()}>+ Add grant</button>
	</div>
	<div class="cards">
		{#each cards as [key, count] (key)}
			<button aria-pressed={filter === key} onclick={() => choose(key)}><b>{count}</b>{key}</button>
		{/each}
	</div>
	<div class="tools">
		<input
			aria-label="Search grants and contacts"
			type="search"
			placeholder="Search grants, funders, contacts or notes"
			bind:value={search}
		/>
		<select aria-label="Application status" bind:value={status}>
			<option value="">All statuses</option>
			{#each statuses as item (item)}<option>{item}</option>{/each}<option>Past grants</option>
		</select>
		<button
			aria-pressed={filter === 'No outreach'}
			onclick={() => choose(filter === 'No outreach' ? 'All grants' : 'No outreach')}
			>No outreach logged</button
		>
	</div>
	<p class="count">{filter} · {log ? history.length : visible.length} shown</p>
	{#if message}<p role="status">{message}</p>{/if}
	{#if failure}<p role="alert">{failure}</p>{/if}
	{#if log}
		{#each history as { g, entry } (entry.id)}
			<article>
				<div class="bar">
					<div><strong>{g.name}</strong><small>{g.funder}</small></div>
					<div class="actions">
						<button onclick={() => open(g)}>Edit grant</button><button onclick={() => open(g, true)}
							>Log outreach</button
						>
					</div>
				</div>
				{@render interaction(g, entry)}
			</article>
		{:else}<p>
				{filter === 'Follow-ups due'
					? 'No outstanding follow-ups match these filters.'
					: 'No matching outreach yet. Open a grant and select Log outreach to record a contact.'}
			</p>{/each}
	{:else}
		{#each visible as g (g.id)}
			{@const next = g.history
				.filter((e) => e.follow_up && !e.completed)
				.sort((a, b) => a.follow_up.localeCompare(b.follow_up))[0]}
			<details>
				<summary>
					<div class="title">
						<strong>{g.name}</strong><small>{g.funder || 'Funder unspecified'}</small>
					</div>
					<div>
						<span>{g.archived ? 'Past · ' : ''}{g.status}</span><small
							class:late={inProgress(g) && !!g.deadline && g.deadline < today}
							>{g.deadline ? 'Due ' + date(g.deadline) : 'No deadline'}</small
						>
					</div>
					<div>
						{g.received !== null
							? 'Received'
							: g.requested !== null
								? 'Requested'
								: 'Potential'}<small>{usd(g.received ?? g.requested ?? g.potential)}</small>
					</div>
					<div>
						{g.history[0]?.contact || 'No outreach logged'}<small
							class:late={next && due(next, today)}
							>{next
								? 'Follow up ' + date(next.follow_up)
								: g.history.length
									? 'Last contact ' + date(g.history[0].contacted_on)
									: g.reminder
										? 'Reminder ' + date(g.reminder)
										: ''}</small
						>
					</div>
				</summary>
				<div class="body">
					<div class="bar">
						<div>Owner · {g.owner || 'Unassigned'}</div>
						<div class="actions">
							<button onclick={() => open(g)}>Edit grant</button><button
								class="primary"
								onclick={() => open(g, true)}>Log outreach</button
							>
						</div>
					</div>
					<div class="facts">
						{#each amountFields as [key, label] (key)}<div>
								{label}<strong>{usd(g[key])}</strong>
							</div>{/each}
						<div>Reminder<strong>{date(g.reminder)}</strong></div>
					</div>
					{#if g.announcement}<p>Announcement required · {g.announcement}</p>{/if}
					<div class="actions">
						{#each links as [key, label] (key)}
							{#if grantLink(g[key])}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a href={grantLink(g[key])} target="_blank" rel="noreferrer">{label} ↗</a>
							{:else if g[key]}<div>{label} · {g[key]}</div>{/if}
						{/each}
					</div>
					{#if g.notes}<p>{g.notes}</p>{/if}
					<h3>Outreach history ({g.history.length})</h3>
					{#each g.history as entry (entry.id)}{@render interaction(g, entry)}{:else}<small
							>No contact recorded for this opportunity.</small
						>{/each}
				</div>
			</details>
		{:else}<p>No grants match these filters.</p>{/each}
	{/if}
</section>

<dialog
	bind:this={dialog}
	aria-labelledby="grant-form-heading"
	oncancel={(e) => {
		if (busy) e.preventDefault();
	}}
>
	{#key revision}
		<form method="POST" action="?/saveGrant&tab=grants" use:enhance={save}>
			<h2 id="grant-form-heading">
				{interactionEdit
					? 'Edit outreach'
					: contacting
						? 'Log outreach'
						: editing
							? 'Edit grant'
							: 'Add grant'}
			</h2>
			<input type="hidden" name="id" value={editing?.id ?? ''} />
			<input type="hidden" name="intent" value={contacting ? 'contact' : 'grant'} />
			{#if contacting}
				<input type="hidden" name="entry" value={interactionEdit?.id ?? ''} />
				<p>{editing?.name} · {editing?.funder}</p>
				<label
					>Person or organization contacted<input
						name="contact"
						value={interactionEdit?.contact ?? ''}
						required
						maxlength="200"
					/></label
				>
				<label
					>Email, phone or other contact details<input
						name="contact_info"
						value={interactionEdit?.contact_info ?? ''}
						maxlength="500"
					/></label
				>
				<div class="pair">
					<label
						>Contact date<input
							type="date"
							name="contacted_on"
							required
							max={today}
							value={interactionEdit?.contacted_on ?? today}
						/></label
					>
					<label
						>Method<select name="channel" value={interactionEdit?.channel ?? 'Email'}
							>{#each channels as item (item)}<option>{item}</option>{/each}</select
						></label
					>
				</div>
				<label
					>Conversation and next steps<textarea
						name="notes"
						value={interactionEdit?.notes ?? ''}
						rows="4"
						maxlength="10000"></textarea></label
				>
				<label
					>Follow-up date (optional)<input
						type="date"
						name="follow_up"
						value={interactionEdit?.follow_up ?? ''}
					/></label
				>
			{:else}
				<label
					>Grant name<input
						id="grant-name"
						name="name"
						required
						maxlength="300"
						value={editing?.name ?? ''}
					/></label
				>
				<div class="pair">
					<label>Funding organization<input name="funder" value={editing?.funder ?? ''} /></label>
					<label>Owner<input name="owner" value={editing?.owner ?? ''} /></label>
					<label
						>Status<select name="status" value={editing?.status ?? 'Potential'}
							>{#each statuses as item (item)}<option value={item}>{item}</option>{/each}</select
						></label
					>
					<label
						>Application deadline<input
							type="date"
							name="deadline"
							value={editing?.deadline ?? ''}
						/></label
					>
					{#each amountFields as [key, label] (key)}
						{@const amount = editing?.[key]}
						<label
							>{label} ($)<input
								type="number"
								min="0"
								step="0.01"
								name={key}
								value={amount == null ? '' : amount / 100}
							/></label
						>
					{/each}
					<label
						>Reminder date<input
							type="date"
							name="reminder"
							value={editing?.reminder ?? ''}
						/></label
					>
				</div>
				{#each links as [key, label] (key)}<label
						>{label} link<input name={key} value={editing?.[key] ?? ''} /></label
					>{/each}
				<label
					>Announcement required<input
						name="announcement"
						value={editing?.announcement ?? ''}
					/></label
				>
				<label
					>Notes<textarea name="notes" rows="3" maxlength="10000" value={editing?.notes ?? ''}
					></textarea></label
				>
				<label class="check"
					><input type="checkbox" name="archived" checked={editing?.archived ?? false} /> File under past
					grants</label
				>
			{/if}
			{#if failure}<p role="alert">{failure}</p>{/if}
			<div class="actions">
				<button class="primary" type="submit" disabled={busy}
					>{busy ? 'Saving…' : contacting ? 'Save outreach' : 'Save grant'}</button
				><button type="button" disabled={busy} onclick={() => dialog.close()}>Cancel</button>
			</div>
		</form>
	{/key}
</dialog>

<style>
	section {
		margin: 1.5rem 0;
		color: #17251e;
	}
	h2,
	h3 {
		max-width: none;
		margin: 0;
		font-size: 1.4rem;
		line-height: 1.2;
		letter-spacing: -0.03em;
	}
	h3 {
		font-size: 1rem;
		margin-top: 1.4rem;
	}
	.bar,
	.tools,
	.actions,
	.interaction,
	.facts {
		display: flex;
		gap: 0.7rem;
		align-items: center;
		flex-wrap: wrap;
	}
	.bar,
	.interaction {
		justify-content: space-between;
	}
	button,
	input,
	select,
	textarea {
		font: inherit;
		min-width: 0;
		border: 1px solid #cccabe;
		border-radius: 0.6rem;
		padding: 0.66rem 0.85rem;
		background: white;
		color: inherit;
	}
	button {
		cursor: pointer;
		font-weight: 700;
		font-size: 0.9rem;
	}
	button:hover,
	summary:hover {
		background: #eff6ee;
	}
	.primary,
	button[aria-pressed='true'] {
		color: white;
		background: #194639;
		border-color: #194639;
	}
	.primary:hover {
		background: #275a4c;
	}
	button:disabled {
		opacity: 0.55;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 0.6rem;
		margin: 1.2rem 0;
	}
	.cards button {
		text-align: left;
	}
	b {
		display: block;
		font-size: 1.45rem;
		margin-bottom: 0.25rem;
	}
	.tools input {
		flex: 1 1 16rem;
	}
	.count,
	small {
		display: block;
		color: #53655f;
		font-size: 0.85rem;
		margin: 0.35rem 0;
	}
	.count {
		margin: 1rem 0;
	}
	details,
	article {
		background: white;
		border-radius: 0.85rem;
		border: 1px solid #dcd8cc;
		margin: 0.55rem 0;
		overflow-wrap: anywhere;
		font-size: 0.94rem;
	}
	article {
		padding: 1rem;
	}
	summary {
		display: grid;
		align-items: center;
		grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 0.8fr) minmax(0, 1.2fr) 1rem;
		gap: 0.85rem;
		cursor: pointer;
		padding: 1rem;
		border-radius: inherit;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary::after {
		content: '+';
		font-size: 1.3rem;
	}
	details[open] summary::after {
		content: '−';
	}
	.title strong {
		font-size: 1rem;
	}
	span {
		display: inline-block;
		font-weight: 700;
		color: #194639;
		background: #e2f0e7;
		border-radius: 1rem;
		padding: 0.2rem 0.55rem;
		font-size: 0.8rem;
	}
	.late,
	[role='alert'] {
		color: #a43c1a;
		font-weight: bold;
	}
	.body,
	.interaction {
		padding: 1rem;
		border-top: 1px solid #e7e4db;
	}
	.interaction {
		margin-top: 0.75rem;
		padding: 0.7rem 0 0;
	}
	.interaction > div {
		flex: 1 1 16rem;
	}
	.facts {
		background: #f7f6ef;
		border-radius: 0.6rem;
		margin: 1rem 0;
		padding: 0.8rem;
		gap: 1.4rem;
		font-size: 0.88rem;
	}
	.facts strong {
		display: block;
		margin-top: 0.25rem;
	}
	p {
		white-space: pre-line;
		line-height: 1.5;
	}
	a {
		color: #194639;
		font-weight: 700;
	}
	dialog {
		border: none;
		border-radius: 1rem;
		width: min(38rem, 94vw);
		max-height: 90dvh;
		padding: 1.4rem;
		color: #17251e;
		overflow-wrap: anywhere;
	}
	dialog::backdrop {
		background: #12282088;
	}
	dialog form,
	.pair,
	label {
		display: grid;
		gap: 0.8rem;
		grid-template-columns: minmax(0, 1fr);
	}
	label {
		gap: 0.35rem;
		font-size: 0.9rem;
		font-weight: 700;
	}
	label input,
	textarea,
	select {
		font-weight: 400;
	}
	.pair {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	.check {
		display: flex;
		align-items: center;
	}
	@media (max-width: 760px) {
		.cards {
			grid-template-columns: repeat(2, 1fr);
		}
		.cards button:last-child {
			grid-column: 1/-1;
		}
		summary {
			grid-template-columns: 1fr 1fr;
			gap: 0.5rem;
		}
		summary::after {
			display: none;
		}
		.title {
			grid-column: 1/-1;
		}
		summary > div:last-child {
			grid-column: 1/-1;
		}
		.pair {
			grid-template-columns: 1fr;
		}
		.tools > * {
			flex: 1;
		}
	}
</style>
