<script lang="ts">
	import { isCompletedProject } from '$lib/project-status';
	import { resolve } from '$app/paths';
	import type { ProjectEventRecord } from '$lib/types/domain';
	import { SvelteDate, SvelteSet } from 'svelte/reactivity';

	type ScheduledProject = {
		project: ProjectEventRecord;
		start: Date;
		end: Date;
	};

	const unavailablePosters = new SvelteSet<string>();
	const WEEKS_VISIBLE = 13;
	const DAY_MS = 24 * 60 * 60 * 1000;

	let { projects }: { projects: ProjectEventRecord[] } = $props();

	function parseDate(value: string): Date | null {
		if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null;
		const date = new Date(`${value}T12:00:00Z`);
		return Number.isNaN(date.getTime()) ? null : date;
	}

	function startOfWeek(date: Date): Date {
		const start = new SvelteDate(date);
		start.setUTCDate(start.getUTCDate() - start.getUTCDay());
		return start;
	}

	function addDays(date: Date, days: number): Date {
		const next = new SvelteDate(date);
		next.setUTCDate(next.getUTCDate() + days);
		return next;
	}

	function addMonths(date: Date, months: number): Date {
		const next = new SvelteDate(date);
		next.setUTCMonth(next.getUTCMonth() + months);
		return startOfWeek(next);
	}

	function daysBetween(left: Date, right: Date): number {
		return Math.round((left.getTime() - right.getTime()) / DAY_MS);
	}

	function sameOrAfter(left: Date, right: Date): boolean {
		return left.getTime() >= right.getTime();
	}

	function sameOrBefore(left: Date, right: Date): boolean {
		return left.getTime() <= right.getTime();
	}

	function dateLabel(date: Date, options: Intl.DateTimeFormatOptions): string {
		return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(date);
	}

	function timelineLabel(start: Date, end: Date): string {
		const startMonth = dateLabel(start, { month: 'short', year: 'numeric' });
		const endMonth = dateLabel(end, { month: 'short', year: 'numeric' });
		return startMonth === endMonth ? startMonth : `${startMonth} – ${endMonth}`;
	}

	function projectRange(project: ProjectEventRecord): ScheduledProject | null {
		const start = parseDate(project.dateValue);
		if (!start) return null;
		const requestedEnd = parseDate(project.endDateValue);
		return {
			project,
			start,
			end: requestedEnd && sameOrAfter(requestedEnd, start) ? requestedEnd : start
		};
	}

	function dateRangeLabel(project: ScheduledProject): string {
		const start = dateLabel(project.start, { month: 'short', day: 'numeric', year: 'numeric' });
		if (project.start.getTime() === project.end.getTime()) return start;
		const end = dateLabel(project.end, { month: 'short', day: 'numeric', year: 'numeric' });
		return `${start} – ${end}`;
	}

	function statusTone(status: string): string {
		const normalized = status.trim().toLocaleLowerCase('en-US');
		if (normalized === 'ongoing') return 'ongoing';
		if (normalized.includes('working') || normalized.includes('progress')) return 'in-progress';
		if (isCompletedProject(normalized)) return 'complete';
		if (normalized.includes('hold') || normalized.includes('cancel')) return 'paused';
		return 'planned';
	}

	function todayDate() {
		const now = new Date();
		return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12));
	}

	function firstOfMonth(date: Date, offset = 0) {
		return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1, 12));
	}

	let format = $state<'gantt' | 'month'>('gantt');
	const today = todayDate();
	let month = $state(firstOfMonth(today));
	let timelineStart = $state(startOfWeek(todayDate()));

	const timelineEnd = $derived(addDays(timelineStart, WEEKS_VISIBLE * 7 - 1));
	const weeks = $derived(
		Array.from({ length: WEEKS_VISIBLE }, (_, index) => addDays(timelineStart, index * 7))
	);
	const scheduledProjects = $derived(
		projects
			.map(projectRange)
			.filter((project): project is ScheduledProject => project !== null)
			.sort((left, right) => left.start.getTime() - right.start.getTime())
	);
	const visibleProjects = $derived(
		scheduledProjects.filter(
			(project) =>
				sameOrBefore(project.start, timelineEnd) && sameOrAfter(project.end, timelineStart)
		)
	);
	const unscheduledProjects = $derived(projects.filter((project) => !parseDate(project.dateValue)));

	const monthEnd = $derived(addDays(firstOfMonth(month, 1), -1));
	const monthProjects = $derived(
		scheduledProjects.filter(({ start, end }) => start <= monthEnd && end >= month)
	);
	const monthWeeks = $derived.by(() => {
		const weeks: Date[][] = [];
		for (let sunday = startOfWeek(month); sunday <= monthEnd; sunday = addDays(sunday, 7)) {
			weeks.push(Array.from({ length: 7 }, (_, i) => addDays(sunday, i)));
		}
		return weeks;
	});
	const projectCount = $derived(format === 'month' ? monthProjects.length : visibleProjects.length);

	function moveTimeline(offset: number) {
		if (format === 'month') {
			month = firstOfMonth(month, offset);
			return;
		}
		timelineStart = addMonths(timelineStart, offset * 3);
	}

	function jumpToToday() {
		if (format === 'month') month = firstOfMonth(todayDate());
		else timelineStart = startOfWeek(todayDate());
	}

	function barStyle(project: ScheduledProject): string {
		const visibleStart = sameOrAfter(project.start, timelineStart) ? project.start : timelineStart;
		const visibleEnd = sameOrBefore(project.end, timelineEnd) ? project.end : timelineEnd;
		const startColumn = Math.floor(daysBetween(visibleStart, timelineStart) / 7) + 1;
		const endColumn = Math.floor(daysBetween(visibleEnd, timelineStart) / 7) + 1;
		return `--gantt-start: ${startColumn}; --gantt-span: ${Math.max(1, endColumn - startColumn + 1)};`;
	}
</script>

{#snippet poster(project: ProjectEventRecord)}
	{@const src = project.record.posterUrl}
	{#if typeof src === 'string' && /^https?:\/\//i.test(src) && !unavailablePosters.has(src)}
		<img
			class="calendar-poster"
			{src}
			alt=""
			width="28"
			height="36"
			loading="lazy"
			decoding="async"
			onerror={() => unavailablePosters.add(src)}
		/>
	{/if}
{/snippet}

<section class="project-gantt" aria-labelledby="project-gantt-title">
	<div class="project-gantt-heading">
		<div>
			<p class="eyebrow">Project calendar</p>
			<h2 id="project-gantt-title">{format === 'month' ? 'Month calendar' : 'Gantt timeline'}</h2>
			<div class="projects-view-tabs calendar-format" role="group" aria-label="Calendar format">
				<button
					type="button"
					class:active={format === 'gantt'}
					aria-pressed={format === 'gantt'}
					onclick={() => (format = 'gantt')}>Gantt</button
				>
				<button
					type="button"
					class:active={format === 'month'}
					aria-pressed={format === 'month'}
					onclick={() => (format = 'month')}>Month</button
				>
			</div>
		</div>
		<div class="project-gantt-controls" aria-label="Calendar navigation">
			<button
				type="button"
				onclick={() => moveTimeline(-1)}
				aria-label={format === 'month' ? 'Previous month' : 'Previous three months'}
			>
				←
			</button>
			<button type="button" class="project-gantt-today" onclick={jumpToToday}>Today</button>
			<button
				type="button"
				onclick={() => moveTimeline(1)}
				aria-label={format === 'month' ? 'Next month' : 'Next three months'}
			>
				→
			</button>
		</div>
	</div>

	<div class="project-gantt-summary" aria-live="polite">
		<span
			>{format === 'month'
				? dateLabel(month, { month: 'long', year: 'numeric' })
				: timelineLabel(timelineStart, timelineEnd)}</span
		>
		<span>{projectCount} scheduled project{projectCount === 1 ? '' : 's'}</span>
	</div>

	{#if format === 'month'}
		<div class="project-gantt-scroll">
			<table
				class="project-month"
				aria-label={dateLabel(month, { month: 'long', year: 'numeric' })}
			>
				<thead
					><tr
						>{#each ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as day (day)}<th scope="col"
								>{day}</th
							>{/each}</tr
					></thead
				>
				<tbody>
					{#each monthWeeks as week (week[0].getTime())}
						<tr>
							{#each week as day (day.getTime())}
								<td>
									{#if day.getUTCMonth() === month.getUTCMonth()}
										<time
											aria-current={day.getTime() === today.getTime() ? 'date' : undefined}
											datetime={day.toISOString().slice(0, 10)}>{day.getUTCDate()}</time
										>
										{#each monthProjects.filter(({ start, end }) => start <= day && end >= day) as entry (entry.project.source + ':' + entry.project.id)}
											<a
												href={resolve('/items/[source]/[id]', {
													source: entry.project.source,
													id: entry.project.id
												})}>{@render poster(entry.project)}{entry.project.title}</a
											>
										{/each}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else if visibleProjects.length}
		<div class="project-gantt-scroll">
			<div class="project-gantt-table" style={`--gantt-weeks: ${WEEKS_VISIBLE};`}>
				<div class="project-gantt-weeks" aria-hidden="true">
					<span>Project</span>
					<div class="project-gantt-week-labels">
						{#each weeks as week (week.toISOString())}
							<time datetime={week.toISOString().slice(0, 10)}
								>{dateLabel(week, { month: 'short', day: 'numeric' })}</time
							>
						{/each}
					</div>
				</div>

				<div class="project-gantt-rows">
					{#each visibleProjects as project (`${project.project.source}:${project.project.id}`)}
						<article class="project-gantt-row">
							<div class="project-gantt-project">
								<a
									href={resolve('/items/[source]/[id]', {
										source: project.project.source,
										id: project.project.id
									})}>{@render poster(project.project)}{project.project.title}</a
								>
								<span>{dateRangeLabel(project)}</span>
							</div>
							<div class="project-gantt-track">
								<a
									class={`project-gantt-bar ${statusTone(project.project.status)}`}
									href={resolve('/items/[source]/[id]', {
										source: project.project.source,
										id: project.project.id
									})}
									style={barStyle(project)}
									aria-label={`${project.project.title}: ${dateRangeLabel(project)}${project.project.status ? `, ${project.project.status}` : ''}`}
								>
									<span>{project.project.status || 'Scheduled'}</span>
								</a>
							</div>
						</article>
					{/each}
				</div>
			</div>
		</div>
	{:else}
		<p class="project-gantt-empty">No projects have dates in this three-month window.</p>
	{/if}

	{#if unscheduledProjects.length}
		<section class="project-gantt-unscheduled" aria-labelledby="unscheduled-projects-title">
			<div>
				<h3 id="unscheduled-projects-title">Not scheduled yet</h3>
				<p>
					{unscheduledProjects.length} project{unscheduledProjects.length === 1 ? '' : 's'} without a
					start date.
				</p>
			</div>
			<div class="project-gantt-unscheduled-list">
				{#each unscheduledProjects as project (`${project.source}:${project.id}`)}
					<a href={resolve('/items/[source]/[id]', { source: project.source, id: project.id })}>
						{@render poster(project)}<span>{project.title}</span>{#if project.status}<small
								>{project.status}</small
							>{/if}
					</a>
				{/each}
			</div>
		</section>
	{/if}
</section>

<style>
	.calendar-format {
		width: fit-content;
		margin-top: 0.6rem;
	}
	.project-month {
		width: 100%;
		min-width: 38rem;
		table-layout: fixed;
		border-collapse: collapse;
	}
	.project-month th,
	.project-month td {
		border: 1px solid #d8d1c5;
		padding: 0.4rem;
		text-align: left;
	}
	.project-month th {
		color: #516258;
		font-size: 0.75rem;
	}
	.project-month td {
		height: 5rem;
		vertical-align: top;
	}
	.project-month time {
		font-size: 0.8rem;
		font-weight: 700;
	}
	.project-month time[aria-current='date'] {
		padding: 0.1rem 0.35rem;
		border-radius: 0.3rem;
		background: #194639;
		color: white;
	}
	.calendar-poster {
		width: 1.75rem;
		height: 2.25rem;
		flex: none;
		object-fit: contain;
		border-radius: 0.18rem;
	}
	.project-gantt-project a {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		overflow-wrap: anywhere;
	}
	.project-month .calendar-poster {
		float: left;
		margin-right: 0.35rem;
	}
	.project-month a {
		display: flow-root;
		margin-top: 0.25rem;
		padding: 0.25rem 0.35rem;
		border-radius: 0.3rem;
		color: #194639;
		background: #e1ece2;
		overflow-wrap: anywhere;
		font-size: 0.76rem;
	}
</style>
