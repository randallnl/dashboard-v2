<script lang="ts">
	import { isCommunityEvent } from '$lib/community-consent';
	import { withEventTime } from '$lib/event-time';
	import EventChecklist from './EventChecklist.svelte';
	import type { Readiness } from '$lib/project-readiness';
	import ContentState from '$lib/components/ContentState.svelte';
	import DataFreshness from '$lib/components/DataFreshness.svelte';
	import type { ProjectEventRecord } from '$lib/types/domain';
	import { isCompletedProject } from '$lib/project-status';
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { projectList } from '$lib/project-list';

	let {
		projects,
		today,
		readiness,
		isAdmin = false,
		showStatusSummary = false,
		hideCompleted = false
	}: {
		projects: ProjectEventRecord[];
		today: string;
		readiness: Map<string, Readiness>;
		isAdmin?: boolean;
		showStatusSummary?: boolean;
		hideCompleted?: boolean;
	} = $props();
	let search = $state('');
	let source = $state('');
	let status = $state('');
	let sort = $state('upcoming');
	let from = $state(untrack(() => (isAdmin ? new Date().toISOString().slice(0, 10) : '')));
	let through = $state('');
	let requestedPage = $state(1);
	const pageSize = 24;
	function filters() {
		return { search, source, status, sort, from, through };
	}
	let applied = $state(untrack(filters));
	const result = $derived(projectList(projects, applied, hideCompleted, today));
	const statuses = $derived(result.statuses);
	const statusCounts = $derived(result.statusCounts);
	const total = $derived(result.matches.length);
	const totalPages = $derived(Math.max(1, Math.ceil(total / pageSize)));
	const page = $derived(Math.min(requestedPage, totalPages));
	const records = $derived(result.matches.slice((page - 1) * pageSize, page * pageSize));
	let brokenPosters = $state<Record<string, boolean>>({});
	let syncing = $state(false);
	let syncMessage = $state('');
	let syncFailed = $state(false);

	const syncedAt = $derived(
		records.reduce((latest, record) => (record.syncedAt > latest ? record.syncedAt : latest), '')
	);
	const projectStatusCounts = $derived.by(() => {
		const named = statusCounts.filter((entry) => entry.status);
		const includesOngoing = named.some(
			(entry) => entry.status.trim().toLocaleLowerCase('en-US') === 'ongoing'
		);
		return includesOngoing ? named : [{ status: 'Ongoing', total: 0 }, ...named];
	});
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

	function dateLabel(value: string): string {
		if (!value) return 'Date not set';
		const parsed = new Date(`${value}T12:00:00Z`);
		return Number.isNaN(parsed.getTime())
			? value
			: new Intl.DateTimeFormat('en-US', {
					month: 'short',
					day: 'numeric',
					year: 'numeric',
					timeZone: 'UTC'
				}).format(parsed);
	}

	function applyFilters(event?: SubmitEvent) {
		event?.preventDefault();
		applied = filters();
		requestedPage = 1;
	}

	function filterByStatus(nextStatus: string) {
		status = nextStatus;
		applyFilters();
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
			applyFilters();
		} catch (cause) {
			syncFailed = true;
			syncMessage = cause instanceof Error ? cause.message : 'Could not synchronize D1.';
		} finally {
			syncing = false;
		}
	}

	$effect(() => {
		const hide = hideCompleted;
		untrack(() => {
			if (hide && isCompletedProject(status)) status = '';
			applyFilters();
		});
	});
</script>

<section class="admin-projects" id="admin" aria-labelledby="admin-projects-title">
	<div class="section-heading">
		<div>
			<p class="eyebrow">{isAdmin ? 'Administrator workspace' : 'Project workspace'}</p>
			<h2 id="admin-projects-title">{isAdmin ? 'Projects and events' : 'Projects'}</h2>
		</div>
		{#if isAdmin}
			<div class="admin-sync-controls">
				<DataFreshness {syncedAt} {syncing} />
				<button type="button" class="secondary-button" onclick={syncNow} disabled={syncing}>
					{syncing ? 'Syncing D1…' : 'Sync D1 now'}
				</button>
			</div>
		{/if}
	</div>
	{#if syncMessage}
		<p class="admin-message" class:error={syncFailed} role={syncFailed ? 'alert' : 'status'}>
			{syncMessage}
		</p>
	{/if}

	{#if showStatusSummary}
		<section class="project-status-summary" aria-labelledby="project-status-summary-title">
			<div class="project-status-summary-heading">
				<div>
					<p class="eyebrow">Project mix</p>
					<h3 id="project-status-summary-title">Projects by status</h3>
				</div>
				<p>Choose a status to filter the project list.</p>
			</div>
			<div class="project-status-filter-cards">
				<button
					type="button"
					class:active={!status}
					aria-pressed={!status}
					onclick={() => filterByStatus('')}
				>
					<span>{hideCompleted ? 'Open projects' : 'All projects'}</span><strong
						>{result.total}</strong
					>
				</button>
				{#each projectStatusCounts as entry (entry.status)}
					<button
						type="button"
						class:active={status === entry.status}
						aria-pressed={status === entry.status}
						onclick={() => filterByStatus(entry.status)}
					>
						<span>{entry.status}</span><strong>{entry.total}</strong>
					</button>
				{/each}
			</div>
		</section>
	{/if}

	<form class="admin-filters" onsubmit={applyFilters}>
		<label
			><span>Search</span><input
				bind:value={search}
				type="search"
				placeholder="Title, owner, location"
			/></label
		>
		<label>
			<span>Source</span>
			<select bind:value={source}>
				<option value="">All sources</option>
				<option value="project">Project management</option>
				<option value="community">Community submissions</option>
			</select>
		</label>
		<label>
			<span>Status</span>
			<select bind:value={status}>
				<option value="">All statuses</option>
				{#each statuses as option (option)}<option value={option}>{option}</option>{/each}
			</select>
		</label>
		<label>
			<span>Sort</span>
			<select bind:value={sort}>
				<option value="upcoming">Upcoming first</option>
				<option value="date-desc">Newest date</option>
				<option value="date-asc">Oldest date</option>
				<option value="title">Title A–Z</option>
				<option value="status">Status</option>
				<option value="priority">Priority</option>
			</select>
		</label>
		<label><span>From</span><input bind:value={from} type="date" /></label>
		<label><span>Through</span><input bind:value={through} type="date" /></label>
		<button type="submit">Apply filters</button>
	</form>

	{#if !records.length}
		<ContentState
			kind="empty"
			title="No matching projects"
			message="Adjust the filters. Monday records refresh automatically every 15 minutes."
		/>
	{:else}
		<p class="result-count">{total} matching record{total === 1 ? '' : 's'}</p>
		<div class="admin-project-grid">
			{#each records as record (`${record.source}:${record.id}`)}
				{@const row = readiness.get(posterKey(record))}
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
							<div class="project-row-heading">
								<div>
									<span class="source-pill"
										>{isCommunityEvent(record) ? 'Community event' : 'Project'}</span
									>
									<h3>{record.title}</h3>
								</div>
								<p>{withEventTime(dateLabel(record.dateValue), record.record.startAt)}</p>
							</div>
							<div class="project-pills">
								{#if record.status}
									<span class="project-pill pill-status">Status · {record.status}</span>
								{/if}
								{#if field(record, 'goal') || field(record, 'category')}
									<span class="project-pill pill-goal">
										Goal · {field(record, 'goal') || field(record, 'category')}
									</span>
								{/if}
								{#if record.location}
									<span class="project-pill pill-location">Location · {record.location}</span>
								{/if}
								{#if field(record, 'strategicGoal')}
									<span class="project-pill pill-strategic">
										Strategic goal · {field(record, 'strategicGoal')}
									</span>
								{/if}
								{#if field(record, 'priority')}
									<span class="project-pill pill-priority">
										Priority · {field(record, 'priority')}
									</span>
								{/if}
							</div>
							<small
								>{record.owner || 'Owner not set'} · Synced {dateLabel(
									record.syncedAt.slice(0, 10)
								)}</small
							>
							<span class="card-primary-action"
								>{record.source === 'community' ? 'View event' : 'Manage'} →</span
							>
						</div>
					</a>

					{#if row?.event}<EventChecklist {row} />{/if}
				</article>
			{/each}
		</div>
		<div class="pagination" aria-label="Project pages">
			<button type="button" onclick={() => (requestedPage = page - 1)} disabled={page <= 1}
				>Previous</button
			>
			<span>Page {page} of {totalPages}</span>
			<button type="button" onclick={() => (requestedPage = page + 1)} disabled={page >= totalPages}
				>Next</button
			>
		</div>
	{/if}
</section>
