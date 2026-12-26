<script lang="ts">
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { isCompletedProject } from '$lib/project-status';
	import SubmissionReview from '$lib/components/SubmissionReview.svelte';
	import VolunteerOpportunities from '$lib/components/VolunteerOpportunities.svelte';
	import { resolve } from '$app/paths';
	import AdminProjectsPanel from '$lib/components/AdminProjectsPanel.svelte';
	import MemberPortalNavigation from '$lib/components/MemberPortalNavigation.svelte';
	import ProjectGantt from '$lib/components/ProjectGantt.svelte';
	import ProjectRail from '$lib/components/WorkingOnItProjects.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const projectCreationFormUrl =
		'https://forms.monday.com/forms/149614b6ad962b636bea5cb12b764e54?r=use1';
	let showCompleted = $state(false);
	const assigned = $derived(
		data.assignments.filter((project) => showCompleted || !isCompletedProject(project.status))
	);
	const calendarProjects = $derived(
		showCompleted
			? data.projects
			: data.projects.filter((project) => !isCompletedProject(project.status))
	);
	const openReviews = $derived(
		data.canViewSubmissions && page.url.searchParams.get('tab') === 'submissions'
	);
	let activeTab = $state<'projects' | 'calendar' | 'submissions'>(
		untrack(() => (openReviews ? 'submissions' : 'projects'))
	);
	let submissionsOpened = $state(untrack(() => openReviews));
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
										>{project.source === 'community'
											? 'Community event'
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
				<ProjectRail kind="ongoing" projects={data.ongoingProjects} />

				<div class="projects-primary-rail">
					<section class="workspace-page-heading" aria-labelledby="projects-page-title">
						<div>
							<p class="eyebrow">Project workspace</p>
							<h1 id="projects-page-title">Projects</h1>
							<a href={resolve('/volunteer')}>Public volunteer opportunities ↗</a>
						</div>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a
							class="workspace-page-action"
							href={projectCreationFormUrl}
							target="_blank"
							rel="noreferrer">Open project form ↗</a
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
								onclick={() => (activeTab = 'calendar')}>Calendar</button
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
					<div
						role="tabpanel"
						id="submissions-panel"
						aria-labelledby="submissions-tab"
						hidden={activeTab !== 'submissions'}
					>
						{#if submissionsOpened && data.canViewSubmissions}<SubmissionReview
								readOnly={!data.canManageSubmissions}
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
						<AdminProjectsPanel showStatusSummary hideCompleted={!showCompleted} />
					</div>
					<div
						id="project-calendar-panel"
						role="tabpanel"
						aria-labelledby="project-calendar-tab"
						hidden={activeTab !== 'calendar'}
					>
						<ProjectGantt projects={calendarProjects} />
					</div>
				</div>

				<ProjectRail kind="priority" projects={data.highPriorityProjects} />
			</div>
		{/if}
	</main>
</div>

<style>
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
