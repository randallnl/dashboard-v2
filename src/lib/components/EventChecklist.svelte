<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import type { Readiness, Requirement } from '$lib/project-readiness';
	let { row }: { row: Readiness } = $props();
	let expanded = $state(false);
	let saving = $state(''),
		error = $state('');
	async function toggle(key: Requirement, skip: boolean) {
		saving = key;
		error = '';
		try {
			const res = await fetch('/api/projects/readiness', {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id: row.p.id, key, skip })
			});
			if (!res.ok) throw new Error();
			await invalidateAll();
		} catch {
			error = 'Could not update the checklist. Refresh and try again.';
		} finally {
			saving = '';
		}
	}
</script>

<details class="readiness" bind:open={expanded}>
	<summary
		><span>Event readiness</span><progress
			max="100"
			value={row.percent ?? 0}
			aria-label="Event readiness"
		></progress><b
			>{row.percent === null
				? 'No requirements'
				: row.percent + '% · ' + row.complete + '/' + row.total}</b
		></summary
	>
	{#if expanded}
		<p>Open an item to update it. Skip anything this event doesn’t need.</p>
		{#each row.checks as check (check.key)}
			<div class:skipped={check.skip}>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href={check.href}
					><span class:done={check.done && !check.skip}
						>{check.skip ? '—' : check.done ? '✓' : '○'}</span
					>
					{check.label}</a
				>
				<button
					type="button"
					disabled={!!saving}
					onclick={() => toggle(check.key, !check.skip)}
					aria-label={(check.skip ? 'Require ' : 'Skip ') + check.label}
					>{saving === check.key ? 'Saving…' : check.skip ? 'Require' : 'Skip'}</button
				>
			</div>
		{/each}
		{#if error}<p role="alert">{error}</p>{/if}
	{/if}
</details>

<style>
	.readiness {
		grid-column: 1/-1;
		padding: 0.65rem 1rem;
		border-top: 1px solid #dedfcf;
		background: #fffdf8;
		color: #204a37;
		font-size: 0.8rem;
	}
	summary {
		cursor: pointer;
		font-weight: 700;
	}
	summary span {
		margin-right: 0.65rem;
	}
	progress {
		width: min(22%, 8rem);
		height: 0.55rem;
		accent-color: #247650;
		vertical-align: middle;
		margin-right: 0.55rem;
	}
	.readiness div {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		justify-content: space-between;
		border-top: 1px solid #e5e9de;
		padding: 0.25rem 0;
	}
	.readiness a {
		color: inherit;
		text-decoration: none;
		font-weight: 600;
	}
	.readiness a:hover {
		text-decoration: underline;
	}
	.readiness p {
		font-size: 0.78rem;
		margin: 0.65rem 0;
		color: #4b6057;
	}
	.skipped a {
		color: #6c716e;
	}
	.done {
		color: #187447;
	}
	.readiness button {
		background: transparent;
		color: #325b48;
		border: none;
		cursor: pointer;
		font-size: 0.77rem;
		text-decoration: underline;
		padding: 0.45rem;
	}
</style>
