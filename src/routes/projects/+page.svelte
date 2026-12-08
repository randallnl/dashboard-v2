<script lang="ts">
	import { resolve } from '$app/paths';
	import AdminProjectsPanel from '$lib/components/AdminProjectsPanel.svelte';
	import MemberPortalNavigation from '$lib/components/MemberPortalNavigation.svelte';
	import ProjectGantt from '$lib/components/ProjectGantt.svelte';
	import ProjectRail from '$lib/components/WorkingOnItProjects.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const projectCreationFormUrl =
		'https://forms.monday.com/forms/149614b6ad962b636bea5cb12b764e54?r=use1';
	let activeTab = $state<'projects' | 'calendar'>('projects');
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

	<main class="projects-main" id="main-content">
		{#if !data.manager}
			<section aria-labelledby="opportunities-title">
				<p class="eyebrow">Projects</p>
				<h1 id="opportunities-title">Open to volunteers</h1>
				{#each data.opportunities as project (project.id)}
					<article id={'project-' + project.id} class="opportunity">
						<h2>{project.title}</h2>
						<p>
							{[project.date_value, project.location, project.status].filter(Boolean).join(' · ')}
						</p>
						{#if project.description}<p>{project.description}</p>{/if}
					</article>
				{:else}<p>No projects are open to volunteers right now.</p>{/each}
			</section>
		{:else}<div class="projects-page-rails">
				<ProjectRail kind="ongoing" projects={data.ongoingProjects} />

				<div class="projects-primary-rail">
					<section class="workspace-page-heading" aria-labelledby="projects-page-title">
						<div>
							<p class="eyebrow">Project workspace</p>
							<h1 id="projects-page-title">Projects</h1>
						</div>
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a
							class="workspace-page-action"
							href={projectCreationFormUrl}
							target="_blank"
							rel="noreferrer">Open project form ↗</a
						>
					</section>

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
					</div>

					<div
						id="projects-panel"
						role="tabpanel"
						aria-labelledby="projects-tab"
						hidden={activeTab !== 'projects'}
					>
						<AdminProjectsPanel showStatusSummary />
					</div>
					<div
						id="project-calendar-panel"
						role="tabpanel"
						aria-labelledby="project-calendar-tab"
						hidden={activeTab !== 'calendar'}
					>
						<ProjectGantt projects={data.projects} />
					</div>
				</div>

				<ProjectRail kind="priority" projects={data.highPriorityProjects} />
			</div>
		{/if}
	</main>
</div>

<style>
	.opportunity {
		border-top: 1px solid #ccd7ce;
		padding: 1rem 0;
		scroll-margin-top: 6rem;
	}
	.opportunity h2 {
		font-size: 1.2rem;
		margin: 0;
	}
	.opportunity p {
		white-space: pre-line;
	}
</style>
