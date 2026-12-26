<script lang="ts">
	import { isCommunityEvent } from '$lib/community-consent';
	import { withEventTime } from '$lib/event-time';
	import EventChecklist from './EventChecklist.svelte';
	import type { Readiness } from '$lib/project-readiness';
	import ContentState from '$lib/components/ContentState.svelte';
	import DataFreshness from '$lib/components/DataFreshness.svelte';
	import type { ProjectEventRecord } from '$lib/types/domain';
	import { isCompletedProject } from '$lib/project-status';
	import {
		projectDay,
		initialList,
		alertLabel,
		type ListState,
		type AttentionItem
	} from '$lib/project-workspace';
	import { invalidateAll } from '$app/navigation';
	import { projectList } from '$lib/project-list';

	let {
		projects,
		today,
		readiness,
		isAdmin = false,
		showStatusSummary = false,
		view = $bindable(initialList()),
		pins = [],
		togglePin,
		firstAction = new Map(),
		hideCompleted = false
	}: {
		projects: ProjectEventRecord[];
		today: string;
		readiness: Map<string, Readiness>;
		isAdmin?: boolean;
		showStatusSummary?: boolean;
		view?: ListState;
		pins?: string[];
		togglePin?: (key: string) => void;
		firstAction?: Map<string, AttentionItem>;
		hideCompleted?: boolean;
	} = $props();
	const pageSize = 24;
	const result = $derived(projectList(projects, view, hideCompleted, today));
	const filtered = $derived(
		Boolean(view.search || view.status || view.source || view.from || view.through)
	);
	function change(patch: Partial<ListState>) {
		view = { ...view, ...patch, page: 1 };
	}
	const total = $derived(result.matches.length);
	const totalPages = $derived(Math.max(1, Math.ceil(total / pageSize)));
	const page = $derived(Math.min(view.page, totalPages));
	const records = $derived(result.matches.slice((page - 1) * pageSize, page * pageSize));
	let brokenPosters = $state<Record<string, boolean>>({});
	let syncing = $state(false);
	let syncMessage = $state('');
	let syncFailed = $state(false);

	const syncedAt = $derived(
		records.reduce((latest, record) => (record.syncedAt > latest ? record.syncedAt : latest), '')
	);
	function field(record: ProjectEventRecord, key: string): string {
		const value = record.record[key];
		return typeof value === 'string' ? value : '';
	}

	function posterKey(record: ProjectEventRecord): string {
		return `${record.source}:${record.id}`;
	}

	function validUrl(value: string): string {
		try {
			const url = new URL(value);
			return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
		} catch {
			return '';
		}
	}

	async function syncNow() {
		syncing = true;
		syncMessage = '';
		syncFailed = false;
		try {
			const response = await fetch('/api/admin/sync/all', { method: 'POST' });
			const result = (await response.json()) as {
				ok?: boolean;
				message?: string;
				failures?: string[];
				results?: Record<
					string,
					{ count?: number; failed?: number; removed?: number; error?: string }
				>;
			};
			if (!response.ok) throw new Error(result.message || 'Could not synchronize D1.');
			syncFailed = result.ok === false;
			const counts = Object.entries(result.results ?? {})
				.filter(([, value]) => typeof value.count === 'number')
				.map(
					([name, value]) =>
						`${name} ${value.count}${value.failed ? ` (${value.failed} failed)` : ''}`
				)
				.join(' · ');
			syncMessage = `${result.message || 'D1 sync completed.'}${counts ? ` ${counts}.` : ''}`;
			await invalidateAll();
		} catch (cause) {
			syncFailed = true;
			syncMessage = cause instanceof Error ? cause.message : 'Could not synchronize D1.';
		} finally {
			syncing = false;
		}
	}

	function paginate(next: number) {
		view.page = next;
		document.getElementById('admin')?.scrollIntoView({ behavior: 'instant' });
	}
	$effect(() => {
		if (hideCompleted && isCompletedProject(view.status)) change({ status: '' });
	});
</script>

<section class="admin-projects" id="admin" aria-label="Project list">
	{#if isAdmin}
		<div class="admin-sync-controls">
			<DataFreshness {syncedAt} {syncing} />
			<button type="button" class="secondary-button" onclick={syncNow} disabled={syncing}>
				{syncing ? 'Syncing D1…' : 'Sync D1 now'}
			</button>
		</div>
	{/if}
	{#if syncMessage}
		<p class="admin-message" class:error={syncFailed} role={syncFailed ? 'alert' : 'status'}>
			{syncMessage}
		</p>
	{/if}

	{#if showStatusSummary}
		<div class="statuses" role="group" aria-label="Filter by status">
			<button type="button" aria-pressed={!view.status} onclick={() => change({ status: '' })}
				><span>{hideCompleted ? 'Open projects' : 'All projects'}</span>
				<strong>{result.total}</strong></button
			>
			{#each result.statusCounts as entry (entry.status)}
				<button
					type="button"
					aria-pressed={view.status === entry.status}
					onclick={() => change({ status: view.status === entry.status ? '' : entry.status })}
					>{entry.status} <strong>{entry.total}</strong></button
				>
			{/each}
		</div>
	{/if}
	<div class="tools">
		<input
			type="search"
			aria-label="Search projects"
			placeholder="Search title, owner or location"
			value={view.search}
			oninput={(e) => change({ search: e.currentTarget.value })}
		/>
		<button
			type="button"
			aria-expanded={view.advanced}
			aria-controls="extra-filters"
			onclick={() => (view.advanced = !view.advanced)}
			>Filters {[view.source, view.from, view.through].filter(Boolean).length || ''}
			{view.advanced ? '▴' : '▾'}</button
		>
		<select
			aria-label="Sort projects"
			value={view.sort}
			onchange={(e) => change({ sort: e.currentTarget.value })}
		>
			<option value="upcoming">Upcoming first</option>
			<option value="date-desc">Newest date</option><option value="date-asc">Oldest date</option>
			<option value="title">Title A–Z</option><option value="status">Status</option><option
				value="priority">Priority</option
			>
		</select>
	</div>
	<div class="extra" id="extra-filters" hidden={!view.advanced}>
		<label
			>Source<select
				value={view.source}
				onchange={(e) => change({ source: e.currentTarget.value, status: '' })}
			>
				<option value="">All sources</option><option value="project">Internal projects</option
				><option value="community">Community submissions</option>
			</select></label
		>
		<label
			>From<input
				type="date"
				value={view.from}
				onchange={(e) => change({ from: e.currentTarget.value })}
			/></label
		>
		<label
			>Through<input
				type="date"
				value={view.through}
				onchange={(e) => change({ through: e.currentTarget.value })}
			/></label
		>
	</div>
	<div class="results">
		<span role="status">{total} matching project{total === 1 ? '' : 's'}</span>
		{#if filtered}<button
				type="button"
				onclick={() => change({ ...initialList(), sort: view.sort, advanced: view.advanced })}
				>Clear filters</button
			>{/if}
	</div>
	{#if !records.length}
		<ContentState
			kind="empty"
			title="No matching projects"
			message="Adjust the filters. Monday records refresh automatically every 15 minutes."
		/>
	{:else}
		<div class="admin-project-grid">
			{#each records as record (`${record.source}:${record.id}`)}
				{@const row = readiness.get(posterKey(record))}
				{@const action = firstAction.get(posterKey(record))}
				<article class="project-tile">
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a class="project-tile-link" href={`/items/${record.source}/${record.id}`}>
						<div class="poster-frame">
							{#if validUrl(field(record, 'posterUrl')) && !brokenPosters[posterKey(record)]}
								<img
									loading="lazy"
									decoding="async"
									src={validUrl(field(record, 'posterUrl'))}
									alt=""
									onerror={() => (brokenPosters[posterKey(record)] = true)}
								/>
							{:else}
								<span aria-hidden="true">{isCommunityEvent(record) ? 'C' : 'P'}</span>
							{/if}
						</div>
						<div class="project-tile-body">
							<h3>{record.title}</h3>
							<p>
								{[
									withEventTime(
										projectDay(record.dateValue) || 'Date not set',
										record.record.startAt
									),
									record.location
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
							<div class="project-pills">
								{#if isCommunityEvent(record)}<span>Community event</span>{/if}
								{#if record.status}<span class="pill-status">{record.status}</span>{/if}
								{#if field(record, 'priority')}<span class="pill-priority"
										>{field(record, 'priority').replace(/ priority$/i, '')} priority</span
									>{/if}
							</div>
						</div>
					</a>
					{#if togglePin}
						<button
							type="button"
							class="pin"
							aria-label={(pins.includes(posterKey(record)) ? 'Unpin ' : 'Pin ') + record.title}
							aria-pressed={pins.includes(posterKey(record))}
							onclick={() => togglePin?.(posterKey(record))}
							>{pins.includes(posterKey(record)) ? '★' : '☆'}</button
						>
					{/if}
					{#if action}
						<!-- eslint-disable svelte/no-navigation-without-resolve -->
						<a
							class="next-action"
							href={action.href}
							data-sveltekit-reload={action.group === 'Unreviewed submissions'}
							>{alertLabel(action)} · {action.action} →</a
						>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
					{#if row?.event}<EventChecklist {row} />{/if}
				</article>
			{/each}
		</div>
		<div class="pagination" aria-label="Project pages">
			<button type="button" onclick={() => paginate(page - 1)} disabled={page <= 1}>Previous</button
			>
			<span>Page {page} of {totalPages}</span>
			<button type="button" onclick={() => paginate(page + 1)} disabled={page >= totalPages}
				>Next</button
			>
		</div>
	{/if}
</section>

<style>
	.admin-projects {
		padding: 0;
		border: 0;
		background: transparent;
		scroll-margin-top: 5rem;
		container-type: inline-size;
	}
	.statuses,
	.tools,
	.extra:not([hidden]),
	.results {
		display: flex;
		gap: 0.45rem;
		align-items: center;
		flex-wrap: wrap;
	}
	.statuses button,
	.tools button,
	.tools input,
	.tools select,
	.extra input,
	.extra select {
		background: #fffdf8;
		color: #194639;
		font: inherit;
		font-size: 0.85rem;
		font-weight: 650;
		min-width: 0;
		border: 1px solid #b9cec0;
		border-radius: 0.6rem;
		padding: 0.68rem;
	}
	.statuses button {
		border-radius: 2rem;
		padding: 0.4rem 0.72rem;
		font-size: 0.8rem;
	}
	.statuses button[aria-pressed='true'],
	.tools button[aria-expanded='true'] {
		background: #194639;
		color: white;
		border-color: #194639;
	}
	.statuses strong {
		margin-left: 0.25rem;
		font-variant-numeric: tabular-nums;
	}
	.tools,
	.extra {
		margin-top: 0.85rem;
	}
	.tools input {
		flex: 1 1 14rem;
		font-weight: 500;
	}
	.extra label {
		display: grid;
		gap: 0.28rem;
		font-size: 0.77rem;
		font-weight: 700;
		flex: 1 1 9rem;
		min-width: 0;
	}
	.results {
		margin-top: 0.8rem;
		justify-content: space-between;
		font-size: 0.82rem;
		color: #465d50;
	}
	.results button,
	.project-tile button.pin {
		background: transparent;
		color: #194639;
		border: none;
		padding: 0.25rem;
		text-decoration: underline;
	}
	.project-tile button.pin {
		font-size: 1.65rem;
		line-height: 1;
		text-decoration: none;
		color: #805719;
		align-self: start;
		padding: 0.65rem;
	}
	.admin-projects .project-tile {
		border: 1px solid #d3dacd;
		border-radius: 0.95rem;
		background: #fffdf8;
	}
	.project-tile:focus-within,
	.project-tile:hover {
		border-color: #54856d;
	}
	.project-tile-link {
		grid-template-columns: clamp(4rem, 17cqw, 7.5rem) minmax(0, 1fr);
	}
	.project-tile-body {
		gap: 0.4rem;
		padding: 0.85rem 0 0.85rem 0.85rem;
	}
	.project-tile h3 {
		white-space: normal;
		overflow-wrap: anywhere;
		margin: 0;
		line-height: 1.25;
	}
	.project-tile p {
		font-size: 0.84rem;
		color: #4a5e53;
		overflow-wrap: anywhere;
	}
	.project-pills span {
		font-size: 0.71rem;
		padding: 0.23rem 0.53rem;
	}
	.poster-frame {
		position: relative;
		min-height: 6rem;
	}
	.poster-frame img {
		position: absolute;
		inset: 0;
	}
	.next-action {
		grid-column: 1/-1;
		background: #fff1dd;
		color: #824023;
		padding: 0.6rem 1rem;
		font-size: 0.8rem;
		font-weight: 700;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.next-action:hover,
	.project-tile-link:hover h3 {
		text-decoration: underline;
	}
	@container (max-width:440px) {
		.tools input {
			flex-basis: 100%;
		}
		.tools select {
			flex: 1;
		}
		.project-tile-body {
			padding-left: 0.6rem;
		}
		.project-tile h3 {
			font-size: 1rem;
		}
	}
</style>
