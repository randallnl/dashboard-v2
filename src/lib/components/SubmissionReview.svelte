<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { beforeNavigate } from '$app/navigation';
	import {
		submissionUrl,
		type Review,
		type ReviewEntry,
		type Submission,
		type SubmissionGroup,
		type Decision,
		type SubmissionFile
	} from '$lib/submissions';
	type LinkedGroup = SubmissionGroup & { projectId: string };
	let {
		readOnly = false,
		onReviewChange,
		projects,
		initialGroup,
		initialProject
	}: {
		readOnly?: boolean;
		onReviewChange?: () => void;
		projects: { id: string; title: string; dateValue: string }[];
		initialGroup: string;
		initialProject: string;
	} = $props();
	let groups = $state<LinkedGroup[]>([]),
		decisions = $state<Decision[]>([]),
		items = $state<Submission[]>([]);
	let group = $state(untrack(() => initialGroup)),
		selected = $state(''),
		search = $state(''),
		filter = $state('');
	let review = $state<Review | null>(null);
	let drafts = $state<Record<string, string>>({});
	let choice = $state<number | undefined>();
	let loading = $state(true),
		reading = $state(false),
		saving = $state(false),
		loaded = $state(false);
	let problem = $state(''),
		feedback = $state('');
	let sequence = 0;
	let showPreviews = $state(false);
	let projectId = $state(''),
		linkMessage = $state(''),
		linkError = $state('');
	const currentGroup = $derived(groups.find((g) => g.id === group));
	const linked = $derived(projects.find((p) => p.id === currentGroup?.projectId));
	const preferred = $derived(projects.find((p) => p.id === initialProject));
	const options = $derived([...projects].sort((a, b) => a.title.localeCompare(b.title)));
	async function saveLink(next: string) {
		if (!currentGroup || busy) return;
		const expected = currentGroup.projectId;
		if (
			expected &&
			!confirm(
				next
					? 'Move this group to the selected project?'
					: 'Unlink this group from its project? Submissions and review notes will stay intact.'
			)
		)
			return;
		linkMessage = '';
		linkError = '';
		saving = true;
		try {
			const result = await api<{ projectId: string }>(
				{ group },
				{ kind: 'link', projectId: next, expected }
			);
			currentGroup.projectId = result.projectId;
			projectId = result.projectId;
			onReviewChange?.();
			linkMessage = next ? 'Project linked.' : 'Project unlinked.';
		} catch (cause) {
			linkError = cause instanceof Error ? cause.message : 'Could not save the project link.';
		} finally {
			saving = false;
		}
	}
	const visible = $derived(
		items.filter(
			(row) =>
				(!filter || filter === (row.status || 'Unassigned')) &&
				row.name.toLowerCase().includes(search.trim().toLowerCase())
		)
	);
	const statuses = $derived([...new Set(items.map((row) => row.status || 'Unassigned'))].sort());
	const index = $derived(visible.findIndex((row) => row.id === selected));
	const chosen = $derived(decisions.find((d) => d.id === choice));
	const dirty = $derived(Object.values(drafts).some((value) => value.trim()));
	const busy = $derived(loading || saving);
	beforeNavigate(({ cancel }) => {
		if (dirty && !confirm('Leave this page and discard unsaved review notes?')) cancel();
	});
	async function api<T>(
		params: Record<string, string>,
		body?: Record<string, unknown>
	): Promise<T> {
		const response = await fetch(
			'/api/projects/submissions?' + new URLSearchParams(params),
			body
				? {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify(body)
					}
				: {}
		);
		const result = (await response.json()) as T & { message?: string };
		if (!response.ok) throw new Error(result.message || 'Could not load submissions.');
		return result;
	}
	function fail(cause: unknown) {
		problem = cause instanceof Error ? cause.message : 'Unable to load submissions.';
	}
	async function loadBoard() {
		loading = true;
		problem = '';
		feedback = '';
		sequence++;
		review = null;
		items = [];
		reading = false;
		selected = '';
		try {
			const result = await api<{ groups: LinkedGroup[]; decisions: Decision[] }>({});
			groups = result.groups;
			decisions = result.decisions;
			loaded = true;
			if (group && groups.some((g) => g.id === group)) await loadGroup(group);
			else {
				if (group) problem = 'This group is no longer available on the submissions board.';
				group = '';
			}
		} catch (cause) {
			fail(cause);
		} finally {
			loading = false;
		}
	}
	async function loadGroup(id: string) {
		group = id;
		linkMessage = '';
		linkError = '';
		projectId = preferred?.id || currentGroup?.projectId || '';
		loading = true;
		reading = false;
		sequence++;
		items = [];
		review = null;
		selected = '';
		search = '';
		filter = '';
		feedback = '';
		problem = '';
		try {
			if (!id) return;
			items = (await api<{ items: Submission[] }>({ group })).items;
			if (items.length) void select(items[0].id);
		} catch (cause) {
			fail(cause);
		} finally {
			loading = false;
		}
	}
	async function select(id: string) {
		const current = ++sequence;
		selected = id;
		showPreviews = false;
		review = null;
		choice = undefined;
		reading = true;
		problem = '';
		feedback = '';
		try {
			const result = await api<Review>({ group, item: id });
			if (current !== sequence) return;
			review = result;
			showPreviews = !/^(yes|true|18\+)/i.test(result.submission.adult);
			updateStatus(result.submission.status);
		} catch (cause) {
			if (current === sequence) fail(cause);
		} finally {
			if (current === sequence) reading = false;
		}
	}
	function updateStatus(status: string) {
		const row = items.find((row) => row.id === selected);
		if (row && row.status !== status) choice = undefined;
		if (row) row.status = status;
		if (review) review.submission.status = status;
	}
	async function save(kind: 'decision' | 'note') {
		if (!review || busy) return;
		const item = review.submission;
		const body = drafts[selected]?.trim();
		if (kind === 'note' && !body) return;
		if (
			kind === 'decision' &&
			(!chosen ||
				!confirm(
					'Change ' +
						item.name +
						' from “' +
						(item.status || 'Unassigned') +
						'” to “' +
						chosen.label +
						'” on Monday? This may trigger board automations.'
				))
		)
			return;
		saving = true;
		feedback = '';
		problem = '';
		try {
			const result = await api<{ entry: ReviewEntry; status: string }>(
				{ group, item: selected },
				kind === 'decision'
					? { kind, expected: item.status, labelId: chosen?.id, label: chosen?.label }
					: { kind, body }
			);
			review.history.unshift(result.entry);
			if (kind === 'note') drafts[selected] = '';
			else choice = undefined;
			updateStatus(result.status);
			onReviewChange?.();
			feedback = kind === 'note' ? 'Review note saved.' : 'Decision confirmed by Monday.';
		} catch (cause) {
			fail(cause);
		} finally {
			saving = false;
		}
	}
	onMount(() => {
		void loadBoard();
	});
</script>

{#snippet files(title: string, list: SubmissionFile[])}
	<section>
		<h4>{title} ({list.length})</h4>
		<div class="files">
			{#each list as file (file)}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href={file.url} target="_blank" rel="noreferrer">
					{#if file.image && showPreviews}<img
							loading="lazy"
							src={file.url}
							alt=""
							referrerpolicy="no-referrer"
							onerror={(e) => e.currentTarget.setAttribute('hidden', '')}
						/>{/if}
					{file.name} ↗</a
				>
			{:else}<small>No files available here.</small>{/each}
		</div>
	</section>
{/snippet}

<section class="review">
	<div class="bar">
		<h2>{readOnly ? 'Submissions · View only' : 'Submission review'}</h2>
		<button disabled={busy} onclick={loadBoard}
			>{readOnly ? 'Refresh submissions' : 'Refresh board'}</button
		>
	</div>
	<div class="filters">
		<label
			>Submission group<select
				disabled={busy}
				value={group}
				onchange={(e) => loadGroup(e.currentTarget.value)}
			>
				<option value="">Choose a group</option>
				{#each groups as g (g.id)}<option value={g.id}
						>{g.title}{!readOnly && g.projectId ? ' · Linked' : ''}</option
					>{/each}</select
			></label
		>
		<label
			>Find an applicant<input
				type="search"
				placeholder="Search names"
				bind:value={search}
				disabled={!group || busy}
			/></label
		>
		<label
			>Status<select bind:value={filter} disabled={!group || busy}
				><option value="">All statuses</option>
				{#each statuses as status (status)}<option value={status}
						>{status} ({items.filter((row) => (row.status || 'Unassigned') === status)
							.length})</option
					>{/each}
			</select></label
		>
	</div>
	{#if currentGroup}
		<div class="linker">
			<div class="actions">
				<strong>Workspace project</strong>
				{#if linked}
					<a href={resolve('/items/[source]/[id]', { source: 'project', id: linked.id })}
						>{linked.title} ↗</a
					>
				{:else}<small
						>{currentGroup.projectId ? 'Linked project unavailable' : 'No project linked'}</small
					>{/if}
			</div>
			{#if !readOnly}<div class="actions">
					<select aria-label="Workspace project" disabled={busy} bind:value={projectId}>
						<option value="">Choose a workspace project</option>
						{#each options as project (project.id)}
							<option value={project.id}
								>{project.title} · {project.dateValue || '#' + project.id}</option
							>
						{/each}
					</select>
					<button
						class="primary"
						disabled={busy || !projectId || projectId === currentGroup.projectId}
						onclick={() => saveLink(projectId)}
						>{currentGroup.projectId ? 'Change project' : 'Link project'}</button
					>
					{#if currentGroup.projectId}<button disabled={busy} onclick={() => saveLink('')}
							>Unlink</button
						>{/if}
				</div>
			{/if}{#if linkMessage}<small role="status">{linkMessage}</small>{/if}
			{#if linkError}<p role="alert">{linkError}</p>{/if}
		</div>
	{:else if preferred && !loading}<p>
			Choose a submission group to link to <strong>{preferred.title}</strong>.
		</p>{/if}
	{#if problem && !review}<p role="alert">{problem}</p>{/if}
	{#if loading}<p role="status">Loading {group ? 'submissions' : 'project groups'}…</p>
	{:else if loaded && !group && !problem && !preferred}<p>
			{groups.length
				? 'Choose a group to view submissions.'
				: 'No groups found on the submissions board.'}
		</p>
	{:else if group}
		<div class="workspace">
			<aside>
				<strong>{visible.length} of {items.length} submissions</strong>
				<div class="queue">
					{#each visible as row (row.id)}
						<button
							aria-pressed={row.id === selected}
							disabled={saving}
							onclick={() => select(row.id)}
						>
							{row.name}<small
								>{row.status || 'Unassigned'}{drafts[row.id]?.trim()
									? ' · Unsaved note'
									: ''}</small
							>
						</button>
					{:else}<p>No matching submissions.</p>{/each}
				</div>
			</aside>
			{#if reading}<p role="status">Loading submission…</p>
			{:else if review}
				{@const item = review.submission}
				<article>
					<div class="bar">
						<div>
							<small>{item.status || 'Unassigned'}</small>
							<h3>{item.name}</h3>
							{item.pronouns}
						</div>
						<div class="actions">
							<button disabled={saving || index <= 0} onclick={() => select(visible[index - 1].id)}
								>Previous</button
							>
							<button
								disabled={saving || !visible.length || index === visible.length - 1}
								onclick={() => select(visible[index + 1].id)}>Next</button
							>
						</div>
					</div>
					{#if index === -1}<small>This submission is outside the current filter.</small>{/if}
					<div class="actions links">
						{#if !readOnly}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a target="_blank" rel="noreferrer" href={item.mondayUrl}>Open in Monday ↗</a>
						{/if}
						{#each [['Website', item.website], ['Social media', item.social]] as [label, value] (label)}
							{#if submissionUrl(value)}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a target="_blank" rel="noreferrer" href={submissionUrl(value)}>{label} ↗</a>
							{:else if value}<span>{label} · {value}</span>{/if}
						{/each}
					</div>
					<div class="facts">
						<div>18+ work<strong>{item.adult || 'Not specified'}</strong></div>
						<div>Needs a table<strong>{item.table || 'Not specified'}</strong></div>
					</div>
					{#key item.id}
						{#if !showPreviews}<button onclick={() => (showPreviews = true)}
								>Show 18+ previews</button
							>{/if}
						{@render files('Work samples / submission', item.samples)}
						{@render files('Logo / promo', item.promo)}
						<h4>Artist bio</h4>
						<p>{item.bio || 'No bio provided.'}</p>
						<h4>Additional information</h4>
						<p>{item.additional || 'None provided.'}</p>
						<details>
							<summary>Accessibility and identity responses</summary>
							<h4>Accessibility needs</h4>
							<p>{item.access || 'No response'}</p>
							<h4>How do you identify?</h4>
							<p>{item.identity || 'No response'}</p>
						</details>
					{/key}
					{#if !readOnly}<div class="tools">
							<label
								>Review note<textarea
									rows="3"
									maxlength="6000"
									placeholder="Shared with dashboard administrators"
									disabled={saving}
									value={drafts[selected] ?? ''}
									oninput={(e) => (drafts[selected] = e.currentTarget.value)}></textarea></label
							>
							<button disabled={saving || !drafts[selected]?.trim()} onclick={() => save('note')}
								>Save note</button
							>
							<div class="decision">
								<label
									>Decision<select bind:value={choice} disabled={saving}>
										<option value={undefined}>Choose Monday status</option>
										{#each decisions as d (d.id)}<option
												value={d.id}
												disabled={d.label.trim() === item.status}>{d.label}</option
											>{/each}
									</select></label
								>
								<button
									class="primary"
									onclick={() => save('decision')}
									disabled={!chosen || saving || chosen.label.trim() === item.status}
									>Save to Monday</button
								>
							</div>
							{#if !decisions.length}<p>
									No decision labels available. Check the Monday status column.
								</p>{/if}
							{#if feedback}<p role="status">{feedback}</p>{/if}
							{#if problem}<p role="alert">{problem}</p>{/if}
						</div>
						<h4>Review history</h4>
						{#each review.history as entry (entry)}
							<div class="entry">
								<small
									>{entry.reviewer_name} · {entry.kind === 'decision' ? 'Decision' : 'Note'} · {new Date(
										entry.created_at
									).toLocaleString()}</small
								>
								<p>{entry.body}</p>
							</div>
						{:else}<small>No dashboard reviews yet.</small>{/each}{/if}
				</article>
			{/if}
		</div>
	{/if}
</section>

<style>
	.linker {
		display: grid;
		gap: 0.55rem;
		margin-bottom: 1rem;
		font-size: 0.9rem;
	}
	.linker select {
		flex: 1 1 15rem;
	}
	.review {
		margin-top: 1rem;
		color: #194639;
		overflow-wrap: anywhere;
		container-type: inline-size;
	}
	.bar,
	.actions {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.bar {
		justify-content: space-between;
	}
	h2,
	h3,
	h4 {
		max-width: none;
		line-height: 1.25;
		letter-spacing: normal;
		margin: 0;
		color: inherit;
	}
	h2,
	h3 {
		font-size: 1.3rem;
	}
	h4 {
		font-size: 0.98rem;
		margin: 1.2rem 0 0.4rem;
	}
	p {
		white-space: pre-wrap;
		margin: 0.45rem 0;
		line-height: 1.5;
		font-size: 0.94rem;
	}
	small {
		display: block;
		font-size: 0.82rem;
		color: #49675d;
	}
	.filters,
	.workspace,
	.decision,
	.facts,
	.files {
		display: grid;
		gap: 0.8rem;
	}
	.filters,
	.facts,
	.tools {
		padding: 1rem;
		border-radius: 1rem;
		background: #edf4ed;
		margin: 1rem 0;
	}
	.filters {
		grid-template-columns: 2fr 1.3fr 1fr;
	}
	.workspace {
		grid-template-columns: minmax(12rem, 28%) minmax(0, 1fr);
		align-items: start;
	}
	aside,
	article {
		min-width: 0;
		background: white;
		border: 1px solid #d6e2db;
		border-radius: 1rem;
		padding: 1rem;
	}
	aside {
		padding: 0.75rem;
		font-size: 0.88rem;
	}
	.queue {
		display: grid;
		max-height: 70vh;
		overflow: auto;
		gap: 0.35rem;
		margin-top: 0.7rem;
	}
	.queue button {
		text-align: left;
		width: 100%;
	}
	.queue small {
		font-weight: 500;
		margin-top: 0.2rem;
	}
	label {
		min-width: 0;
		display: grid;
		gap: 0.35rem;
		font-size: 0.88rem;
		font-weight: 700;
	}
	input,
	textarea,
	select,
	button {
		min-width: 0;
		border: 1px solid #bed1c7;
		border-radius: 0.65rem;
		background: white;
		color: inherit;
		font: inherit;
		padding: 0.65rem;
	}
	input,
	textarea,
	select {
		width: 100%;
		font-weight: 450;
	}
	textarea {
		resize: vertical;
	}
	button {
		cursor: pointer;
		font-size: 0.86rem;
		font-weight: 700;
	}
	button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	button:hover:enabled,
	button[aria-pressed='true'] {
		background: #e4f2dd;
		border-color: #317553;
	}
	button.primary {
		background: #194639;
		color: white;
	}
	button.primary:hover:enabled {
		background: #2c6754;
	}
	.links {
		font-size: 0.9rem;
		margin-top: 0.9rem;
	}
	a {
		color: #165342;
		font-weight: 650;
	}
	.facts {
		grid-template-columns: 1fr 1fr;
		font-size: 0.9rem;
	}
	.facts strong {
		display: block;
	}
	.files {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
	}
	.files a {
		display: block;
		padding: 0.55rem;
		border: 1px solid #d6e2db;
		border-radius: 0.6rem;
		font-size: 0.86rem;
	}
	img:not([hidden]) {
		display: block;
		width: 100%;
		height: 11rem;
		object-fit: contain;
		margin-bottom: 0.5rem;
	}
	summary {
		cursor: pointer;
		font-weight: 650;
		font-size: 0.94rem;
	}
	details,
	.entry,
	.decision {
		margin-top: 1rem;
		padding-top: 0.85rem;
		border-top: 1px solid #ccdbd1;
	}
	.tools > button {
		margin-top: 0.6rem;
	}
	.decision {
		grid-template-columns: 1fr auto;
		align-items: end;
	}
	[role='alert'] {
		color: #982f29;
	}
	@container (max-width: 40rem) {
		.workspace,
		.filters,
		.decision {
			grid-template-columns: minmax(0, 1fr);
		}
		.queue {
			max-height: 11rem;
		}
	}
</style>
