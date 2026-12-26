<script lang="ts">
	import type { ProjectEventRecord } from '$lib/types/domain';
	import { projectDay } from '$lib/project-workspace';
	import { projectKey } from '$lib/project-readiness';
	const titles = {
		ongoing: 'Ongoing',
		priority: 'High priority',
		recent: 'Recently viewed',
		pins: 'Pinned'
	};
	let {
		projects,
		kind,
		onunpin
	}: {
		projects: ProjectEventRecord[];
		kind: keyof typeof titles;
		onunpin?: (key: string) => void;
	} = $props();
</script>

<aside class="project-rail" class:priority-rail={kind === 'priority'} aria-label={titles[kind]}>
	<div class="project-rail-heading">
		<h2>{titles[kind]}</h2>
		<span class="project-rail-count">{projects.length}</span>
	</div>
	{#each projects as project (projectKey(project))}
		<div class="shortcut">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a href={`/items/${project.source}/${project.id}`}
				>{project.title}
				{#if kind === 'priority' || kind === 'ongoing'}<small
						>{[projectDay(project.dateValue), kind === 'priority' ? project.status : project.owner]
							.filter(Boolean)
							.join(' · ')}</small
					>{/if}
			</a>
			{#if onunpin}<button
					type="button"
					aria-label={'Unpin ' + project.title}
					onclick={() => onunpin?.(projectKey(project))}>★</button
				>{/if}
		</div>
	{:else}
		<p>{kind === 'pins' ? 'Use the star on a project to pin it here.' : 'No projects here yet.'}</p>
	{/each}
</aside>

<style>
	.project-rail {
		position: static;
		padding: 1rem;
		min-width: 0;
	}
	.project-rail-heading h2 {
		font-size: 1.06rem;
	}
	.shortcut {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		margin-top: 0.6rem;
		border-top: 1px solid #28463526;
		padding-top: 0.6rem;
	}
	a {
		flex: 1;
		color: #193c2c;
		font-weight: 750;
		font-size: 0.88rem;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	a:hover {
		text-decoration: underline;
	}
	button {
		background: none;
		border: 0;
		font-size: 1.3rem;
		color: #875219;
		cursor: pointer;
		padding: 0.35rem;
	}
	small,
	p {
		display: block;
		font-size: 0.78rem;
		line-height: 1.4;
		color: #455746;
		font-weight: 500;
		margin: 0.25rem 0 0;
	}
</style>
