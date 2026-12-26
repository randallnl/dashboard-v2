<script lang="ts">
	import { onMount } from 'svelte';
	import type { Readiness, ReviewCount, Alert } from '$lib/project-readiness';
	let { rows, admin }: { rows: Readiness[]; admin: boolean } = $props();
	let counts = $state<ReviewCount[]>([]),
		reviewState = $state('');
	let sequence = 0;
	export async function reviews() {
		if (!admin) return;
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
	onMount(() => {
		if (admin) void reviews();
	});
	const groups = $derived.by(() => {
		const alerts: Alert[] = rows.flatMap((row) => row.alerts);
		for (const c of counts) {
			const row = rows.find((r) => r.p.id === c.projectId && r.p.source === 'project' && r.active);
			if (row && c.count)
				alerts.push({
					group: 'Unreviewed submissions',
					title: row.p.title,
					detail: c.count + ' awaiting review',
					date: row.p.dateValue,
					href: '/projects?tab=submissions&group=' + encodeURIComponent(c.group)
				});
		}
		const order = [
			'Consent objections',
			'Overdue tasks',
			'Host needed',
			'Missing public details',
			'Pending consent',
			'Unreviewed submissions',
			'Past event cleanup',
			'Quiet for 30+ days'
		];
		return order
			.map((name) => ({
				name,
				items: alerts
					.filter((a) => a.group === name)
					.sort((a, b) => (a.date || 'z').localeCompare(b.date || 'z'))
			}))
			.filter((g) => g.items.length);
	});
</script>

<aside class="attention" aria-label="Needs attention">
	<header>
		<h2>Needs attention</h2>
		<b>{groups.reduce((n, g) => n + g.items.length, 0)}</b>
	</header>
	<p>Host and public details cover the next 30 days.</p>
	{#each groups as group, i (group.name)}
		<details open={i === 0}>
			<summary>{group.name} <strong>{group.items.length}</strong></summary>
			<div>
				{#each group.items as item (item.href + item.detail)}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href={item.href} data-sveltekit-reload={item.group === 'Unreviewed submissions'}
						><b>{item.title}</b><span>{item.detail} →</span></a
					>
				{/each}
			</div>
		</details>
	{:else}{#if !reviewState}<p>Nothing needs attention right now.</p>{/if}{/each}
	{#if reviewState}<small
			>{reviewState}
			{#if !reviewState.includes('…')}<button type="button" onclick={reviews}>Retry</button
				>{/if}</small
		>{/if}
</aside>

<style>
	.attention {
		background: #fff4ec;
		color: #4e2b21;
		padding: 1rem;
		border: 1px solid #edc5af;
		border-radius: 1rem;
		overflow-wrap: anywhere;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.35rem;
	}
	header b {
		background: #90391f;
		color: white;
		border-radius: 2rem;
		padding: 0.22rem 0.55rem;
		font-size: 0.8rem;
	}
	.attention h2 {
		font-size: 1.08rem;
		line-height: 1.2;
		margin: 0;
		color: inherit;
	}
	.attention p,
	small {
		display: block;
		font-size: 0.77rem;
		line-height: 1.45;
		margin: 0.55rem 0;
		color: #755140;
	}
	details {
		border-top: 1px solid #ebcdbc;
	}
	summary {
		cursor: pointer;
		font-size: 0.81rem;
		font-weight: 750;
		padding: 0.7rem 0;
	}
	strong {
		float: right;
		color: #933b24;
	}
	details div {
		display: grid;
		gap: 0.4rem;
		max-height: 18rem;
		overflow: auto;
		margin-bottom: 0.6rem;
	}
	.attention a {
		display: grid;
		gap: 0.22rem;
		background: white;
		padding: 0.65rem;
		border-radius: 0.6rem;
		font-size: 0.81rem;
		color: #382e26;
		text-decoration: none;
	}
	.attention a:hover {
		box-shadow: inset 0 0 0 1px #bb704a;
	}
	.attention span {
		color: #85513a;
		font-size: 0.75rem;
		line-height: 1.4;
	}
</style>
