<script lang="ts">
	import { readiness, projectKey } from '$lib/project-readiness';
	import ProjectAttention from '$lib/components/ProjectAttention.svelte';
	import PublishingDashboard from '$lib/components/PublishingDashboard.svelte';
	import { beforeNavigate, afterNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { isCompletedProject } from '$lib/project-status';
	import SubmissionReview from '$lib/components/SubmissionReview.svelte';
	import VolunteerOpportunities from '$lib/components/VolunteerOpportunities.svelte';
	import { resolve } from '$app/paths';
	import AdminProjectsPanel from '$lib/components/AdminProjectsPanel.svelte';
	import MemberPortalNavigation from '$lib/components/MemberPortalNavigation.svelte';
	import ProjectGantt from '$lib/components/ProjectGantt.svelte';
	import ProjectRail from '$lib/components/WorkingOnItProjects.svelte';
	import type { PageData } from './$types';

	import {
		attentionItems,
		initialList,
		readKeys,
		saveKeys,
		shortcuts,
		type AttentionItem
	} from '$lib/project-workspace';
	import type { ReviewCount } from '$lib/project-readiness';

	let { data }: { data: PageData } = $props();
	const projectCreationFormUrl =
		'https://forms.monday.com/forms/149614b6ad962b636bea5cb12b764e54?r=use1';
	const rows = $derived(
		data.projects.flatMap((p) => {
			const info = data.facts?.[projectKey(p)];
			return info ? [readiness(p, info, data.today, data.store, data.now)] : [];
		})
	);
	const byKey = $derived(new Map(rows.map((r) => [projectKey(r.p), r])));
	let reviewState = $state(''),
		sequence = 0;
	let counts = $state<ReviewCount[]>([]);
	async function reviews() {
		if (!data.manager || !data.canManageSubmissions) return;
		const request = ++sequence;
		reviewState = 'Checking submissions…';
		try {
			const response = await fetch('/api/projects/submissions?attention=1');
			if (!response.ok) throw new Error();
			const result = (await response.json()) as { counts: ReviewCount[]; partial: boolean };
			if (request !== sequence) return;
			counts = result.counts;
			reviewState = result.partial ? 'Some submission groups are unavailable.' : '';
		} catch {
			if (request === sequence) reviewState = 'Could not check submissions.';
		}
	}
	const items = $derived(attentionItems(rows, counts));
	const firstAction = $derived.by(() => {
		const actions = new SvelteMap<string, AttentionItem>();
		for (const item of items) if (!actions.has(item.key)) actions.set(item.key, item);
		return actions;
	});
	let view = $state(initialList());
	let pins = $state<string[]>([]),
		recent = $state<string[]>([]),
		pinWarning = $state(false);
	function refreshShortcuts() {
		pins = readKeys(data.member.id, 'pins');
		recent = readKeys(data.member.id, 'recent');
	}
	function togglePin(key: string) {
		pins = pins.includes(key) ? pins.filter((id) => id !== key) : [key, ...pins];
		pinWarning = !saveKeys(data.member.id, 'pins', pins);
	}
	onMount(() => {
		if (!data.manager) return;
		refreshShortcuts();
		void reviews();
		window.addEventListener('storage', refreshShortcuts);
		return () => window.removeEventListener('storage', refreshShortcuts);
	});
	let showCompleted = $state(false);
	const assigned = $derived(
		data.assignments.filter((project) => showCompleted || !isCompletedProject(project.status))
	);
	const calendarProjects = $derived(
		showCompleted
			? data.projects
			: data.projects.filter((project) => !isCompletedProject(project.status))
	);
	const recentProjects = $derived(shortcuts(recent, calendarProjects));
	const openReviews = $derived(
		data.canViewSubmissions && page.url.searchParams.get('tab') === 'submissions'
	);
	let activeTab = $state<'projects' | 'calendar' | 'submissions' | 'publishing'>(
		untrack(() =>
			openReviews
				? 'submissions'
				: page.url.searchParams.get('tab') === 'publishing'
					? 'publishing'
					: 'projects'
		)
	);
	export const snapshot = {
		capture: () => ({ activeTab, showCompleted, view: $state.snapshot(view) }),
		restore: (state: {
			activeTab: typeof activeTab;
			showCompleted: boolean;
			view: ReturnType<typeof initialList>;
		}) => {
			if (state.activeTab === 'submissions' && !data.canViewSubmissions) return;
			view = { ...initialList(), ...state.view };
			activeTab = state.activeTab;
			calendarOpened = activeTab === 'calendar';
			submissionsOpened = activeTab === 'submissions';
			showCompleted = state.showCompleted;
		}
	};
	let calendarOpened = $state(false);
	let submissionsOpened = $state(untrack(() => openReviews));
	// SvelteKit snapshots handle browser history. Also restore explicit links back from details.
	const returnKey = $derived('project-return:' + data.member.id);
	beforeNavigate(({ to }) => {
		if (!data.manager || !to?.url.pathname.startsWith('/items/')) return;
		try {
			sessionStorage.setItem(
				returnKey,
				JSON.stringify({ ...snapshot.capture(), scroll: window.scrollY, path: to.url.pathname })
			);
		} catch {
			/* History navigation still works without session storage. */
		}
	});
	afterNavigate(({ from, type, to }) => {
		if (
			!data.manager ||
			!from?.url.pathname.startsWith('/items/') ||
			type === 'popstate' ||
			to?.url.search
		)
			return;
		try {
			const saved = sessionStorage.getItem(returnKey);
			if (!saved) return;
			sessionStorage.removeItem(returnKey);
			const state = JSON.parse(saved);
			if (state.path !== from.url.pathname) return;
			snapshot.restore(state);
			void tick().then(() => requestAnimationFrame(() => window.scrollTo(0, state.scroll)));
		} catch {
			/* Ignore invalid or unavailable storage. */
		}
	});
</script>

<svelte:head>
	<title>Projects · CoLab</title>
	<meta
		name="description"
		content="CoLab's shared workspace for managing projects and their details."
	/>
</svelte:head>

<div class="projects-workspace">
	<header class="dashboard-header projects-header">
		<a class="brand" href={resolve('/')} aria-label="CoLab dashboard home">
			<span class="brand-mark" aria-hidden="true">Q</span><span>CoLab</span>
		</a>
		<MemberPortalNavigation
			active="projects"
			isViewingAs={data.isViewingAs}
			capabilities={data.capabilities}
			viewerCapabilities={data.viewerCapabilities}
		/>
		<div class="member-menu">
			<div>
				<strong>{data.member.preferredName}</strong><span>{data.member.membershipType}</span>
			</div>
			<form method="POST" action={resolve('/api/auth/logout')}>
				<button type="submit" class="text-button">Sign out</button>
			</form>
		</div>
	</header>

	<main class="projects-main" class:member-projects={!data.manager} id="main-content">
		{#if !data.manager && openReviews}
			<section class="projects-primary-rail">
				<a href={resolve('/projects')}>← My projects</a>
				{#key page.url.search}
					<SubmissionReview
						readOnly
						projects={data.assignments.filter((item) => item.source === 'project')}
						initialProject=""
						initialGroup={page.url.searchParams.get('group') ?? ''}
					/>
				{/key}
			</section>
		{:else if !data.manager}
			{#if data.assignments.length}
				<section class="assigned" aria-labelledby="my-projects">
					<div class="view-controls">
						<h2 id="my-projects">My projects</h2>
						{#if data.assignments.some((project) => isCompletedProject(project.status))}
							<label
								><input type="checkbox" bind:checked={showCompleted} /> Show completed projects</label
							>
						{/if}
					</div>
					<div class="assigned-list">
						{#each assigned as project (project.source + project.id)}
							<a href={resolve('/items/[source]/[id]', { source: project.source, id: project.id })}>
								<span
									><b
										>{project.source === 'community' || project.communityLed
											? 'Community event'
											: project.hosting === -1
												? 'Tagged'
												: project.hosting === null
													? 'At CoLab'
													: project.hosting
														? 'Host'
														: 'Volunteer'}</b
									>{project.status}</span
								>
								<strong>{project.title} →</strong>
								<small
									>{[project.dateValue || 'Date TBD', project.location]
										.filter(Boolean)
										.join(' · ')}</small
								>
							</a>
						{:else}<p>All projects here are complete.</p>{/each}
					</div>
				</section>
			{/if}
			<VolunteerOpportunities
				compact
				readOnly={data.isViewingAs}
				opportunities={data.opportunities}
				signedIn
			/>
		{:else}<div class="projects-page-rails">
				<div class="left-rail">
					{#if pinWarning}<p role="status">
							Pins are temporary because browser storage is unavailable.
						</p>{/if}
					<ProjectRail
						kind="pins"
						projects={shortcuts(pins, calendarProjects)}
						onunpin={togglePin}
					/>
					{#if recentProjects.length}<ProjectRail kind="recent" projects={recentProjects} />{/if}
					<ProjectRail kind="ongoing" projects={data.ongoingProjects} />
				</div>

				<div class="projects-primary-rail">
					<section class="workspace-page-heading" aria-labelledby="projects-page-title">
						<div>
							<h1 id="projects-page-title">Projects</h1>
							<a href={resolve('/volunteer')}>Public volunteer opportunities ↗</a>
						</div>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a
							class="workspace-page-action"
							href={projectCreationFormUrl}
							target="_blank"
							rel="noreferrer">+ New project ↗</a
						>
					</section>

					<div class="view-controls">
						<div class="projects-view-tabs" role="tablist" aria-label="Projects workspace views">
							<button
								id="projects-tab"
								type="button"
								role="tab"
								aria-controls="projects-panel"
								aria-selected={activeTab === 'projects'}
								class:active={activeTab === 'projects'}
								onclick={() => (activeTab = 'projects')}>Projects</button
							>
							<button
								id="project-calendar-tab"
								type="button"
								role="tab"
								aria-controls="project-calendar-panel"
								aria-selected={activeTab === 'calendar'}
								class:active={activeTab === 'calendar'}
								onclick={() => {
									calendarOpened = true;
									activeTab = 'calendar';
								}}>Calendar</button
							>
							<button
								type="button"
								id="publishing-tab"
								role="tab"
								aria-controls="publishing-panel"
								aria-selected={activeTab === 'publishing'}
								class:active={activeTab === 'publishing'}
								onclick={() => (activeTab = 'publishing')}>Publishing</button
							>
							{#if data.canViewSubmissions}<button
									id="submissions-tab"
									type="button"
									role="tab"
									aria-controls="submissions-panel"
									aria-selected={activeTab === 'submissions'}
									class:active={activeTab === 'submissions'}
									onclick={() => {
										submissionsOpened = true;
										activeTab = 'submissions';
									}}>Submissions</button
								>{/if}
						</div>

						{#if activeTab !== 'submissions'}<label
								><input type="checkbox" bind:checked={showCompleted} /> Show completed projects</label
							>{/if}
					</div>
					{#if !data.facts}<p role="alert">
							Readiness, attention and publishing details are unavailable. <button
								type="button"
								onclick={() => invalidateAll()}>Retry</button
							>
						</p>{/if}
					<div
						role="tabpanel"
						id="submissions-panel"
						aria-labelledby="submissions-tab"
						hidden={activeTab !== 'submissions'}
					>
						{#if submissionsOpened && data.canViewSubmissions}<SubmissionReview
								readOnly={!data.canManageSubmissions}
								onReviewChange={() => void reviews()}
								projects={data.projects.filter((item) => item.source === 'project')}
								initialGroup={page.url.searchParams.get('group') ?? ''}
								initialProject={data.canManageSubmissions
									? (page.url.searchParams.get('project') ?? '')
									: ''}
							/>{/if}
					</div>
					<div
						id="projects-panel"
						role="tabpanel"
						aria-labelledby="projects-tab"
						hidden={activeTab !== 'projects'}
					>
						<AdminProjectsPanel
							projects={data.projects}
							today={data.today}
							readiness={byKey}
							bind:view
							{pins}
							{togglePin}
							{firstAction}
							showStatusSummary
							hideCompleted={!showCompleted}
						/>
					</div>
					<div
						id="project-calendar-panel"
						role="tabpanel"
						aria-labelledby="project-calendar-tab"
						hidden={activeTab !== 'calendar'}
					>
						{#if calendarOpened}<ProjectGantt projects={calendarProjects} />{/if}
					</div>
					<div
						id="publishing-panel"
						role="tabpanel"
						aria-labelledby="publishing-tab"
						hidden={activeTab !== 'publishing'}
					>
						{#if activeTab === 'publishing' && data.facts}<PublishingDashboard
								{rows}
								{showCompleted}
							/>{/if}
					</div>
				</div>

				<div class="right-rail">
					{#if data.facts}<ProjectAttention
							{items}
							{reviewState}
							retry={reviews}
						/>{/if}<ProjectRail kind="priority" projects={data.highPriorityProjects} />
				</div>
			</div>
		{/if}
	</main>
</div>

<style>
	.workspace-page-heading div a {
		color: #305e4c;
		font-size: 0.85rem;
		font-weight: 650;
		text-underline-offset: 0.18rem;
	}
	.left-rail,
	.right-rail {
		display: grid;
		gap: 1rem;
		min-width: 0;
		align-self: start;
	}
	@media (max-width: 800px) {
		.projects-page-rails .projects-primary-rail {
			grid-row: 1;
		}
		.left-rail,
		.right-rail {
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		}
	}
	.projects-view-tabs {
		flex-wrap: wrap;
		max-width: 100%;
	}

	.projects-main.member-projects {
		width: min(var(--workspace-center), var(--workspace-width));
		padding-top: clamp(1.5rem, 3vw, 2.5rem);
	}
	.assigned {
		margin-bottom: clamp(1.75rem, 4vw, 3rem);
		color: #194639;
	}
	.assigned .view-controls {
		margin-top: 0;
	}
	.assigned h2 {
		font-size: 1.4rem;
		max-width: none;
		margin: 0;
	}
	.assigned-list {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 30rem), 1fr));
		gap: 1rem;
		margin-top: 1rem;
	}
	.assigned-list a {
		display: grid;
		align-content: start;
		gap: 0.6rem;
		background: white;
		border: 1px solid #cadacc;
		border-radius: 1rem;
		padding: clamp(1rem, 2vw, 1.4rem);
		text-decoration: none;
		color: inherit;
		overflow-wrap: anywhere;
	}
	.assigned-list a:hover,
	.assigned-list a:focus-visible {
		border-color: #194639;
	}
	.assigned-list span {
		display: flex;
		flex-wrap: wrap;
		gap: 0.55rem;
		align-items: center;
		font-size: 0.8rem;
	}
	.assigned-list b {
		background: #e4f2dd;
		border-radius: 2rem;
		padding: 0.25rem 0.65rem;
	}
	.assigned-list small {
		font-size: 0.9rem;
	}
	.view-controls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin-top: 1.15rem;
	}
	.view-controls .projects-view-tabs {
		flex-wrap: wrap;
		margin-top: 0;
	}
	.view-controls label {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		cursor: pointer;
		font-size: 0.9rem;
		font-weight: 650;
		color: #194639;
	}
	.view-controls input {
		accent-color: #194639;
		width: 1rem;
		height: 1rem;
	}
</style>
