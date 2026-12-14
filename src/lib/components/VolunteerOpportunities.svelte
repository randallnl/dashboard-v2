<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Opportunity } from '$lib/server/volunteer-tasks';
	let { opportunities, signedIn }: { opportunities: Opportunity[]; signedIn: boolean } = $props();

	function date(value: string) {
		return new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		});
	}
</script>

<section aria-labelledby="opportunities-title">
	<p class="eyebrow">Queerlective</p>
	<h1 id="opportunities-title">Volunteer opportunities</h1>
	<div class="list">
		{#each opportunities as task (task.project_id + '-' + task.task_id)}
			<article>
				{#if task.due_date}<span>Due {date(task.due_date)}</span>{/if}
				<h2>{task.title}</h2>
				<p class="description">{task.description}</p>
				<footer>
					<strong>{task.project_title}</strong>
					{#if task.date_value}<div>
							{date(
								task.date_value
							)}{#if task.end_date_value && task.end_date_value !== task.date_value}
								– {date(task.end_date_value)}{/if}
						</div>{/if}
					{#if task.location}<div>{task.location}</div>{/if}
				</footer>
				{#if signedIn}
					<a href={resolve('/items/[source]/[id]', { source: 'project', id: task.project_id })}
						>View full project →</a
					>
				{:else}
					<a href={resolve('/')}>Sign in to see project details →</a>
				{/if}
			</article>
		{:else}<p>There are no open volunteer tasks right now.</p>{/each}
	</div>
</section>

<style>
	h1 {
		font-size: clamp(2rem, 5vw, 3rem);
		max-width: none;
		margin: 0.4rem 0 1.5rem;
	}
	.list {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
		gap: 1rem;
	}
	article {
		background: white;
		border: 1px solid #d8d1c5;
		border-radius: 1rem;
		padding: 1.4rem;
		overflow-wrap: anywhere;
		display: flex;
		flex-direction: column;
		align-items: start;
		gap: 0.8rem;
	}
	h2 {
		font-size: 1.45rem;
		margin: 0;
	}
	.description {
		white-space: pre-line;
		margin: 0 0 0.6rem;
		line-height: 1.5;
	}
	span {
		padding: 0.35rem 0.65rem;
		background: #e5f1e8;
		color: #194639;
		border-radius: 1rem;
		font-weight: 700;
		font-size: 0.9rem;
	}
	footer {
		margin-top: auto;
		border-top: 1px solid #ddd;
		width: 100%;
		padding-top: 0.85rem;
		line-height: 1.5;
	}
	a {
		color: #194639;
		font-weight: 700;
	}
</style>
