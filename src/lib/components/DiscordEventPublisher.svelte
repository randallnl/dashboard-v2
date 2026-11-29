<script lang="ts">
	import { resolve } from '$app/paths';
	let {
		projectId,
		startDate,
		endDate,
		location,
		existingUrl,
		pending
	}: {
		projectId: string;
		startDate: string;
		endDate: string;
		location: string;
		existingUrl: string;
		pending: boolean;
	} = $props();
	let savedUrl = $state('');
	let busy = $state(false);
	let message = $state('');
	async function publish(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		try {
			const form = new FormData(event.currentTarget as HTMLFormElement);
			for (const key of ['start', 'end']) {
				const date = new Date(`${form.get(key + 'Date')}T${form.get(key + 'Time')}`);
				form.set(key, date.toISOString());
			}
			form.set('projectId', projectId);
			const response = await fetch(resolve('/api/projects/discord'), {
				method: 'POST',
				body: form
			});
			const result = (await response.json()) as { url: string; message?: string };
			if (!response.ok) throw new Error(result.message || 'Could not create the Discord event.');
			savedUrl = result.url;
		} catch (cause) {
			message = cause instanceof Error ? cause.message : 'Could not create the Discord event.';
		} finally {
			busy = false;
		}
	}
</script>

{#if savedUrl || existingUrl}
	<a href={savedUrl || existingUrl} target="_blank" rel="noreferrer">Open Discord event ↗</a>
{:else if pending}
	<span>Publishing status pending. Check the server’s Events list.</span>
{:else}
	<details>
		<summary>Add to Discord events</summary>
		<form onsubmit={publish}>
			<p>Times use your device’s time zone.</p>
			<label>Start date <input type="date" name="startDate" value={startDate} required /></label>
			<label>Start time <input type="time" name="startTime" required /></label>
			<label
				>End date <input type="date" name="endDate" value={endDate || startDate} required /></label
			>
			<label>End time <input type="time" name="endTime" required /></label>
			<label
				>Event location <input name="location" value={location} maxlength="100" required /></label
			>
			<button disabled={busy}>{busy ? 'Creating…' : 'Create Discord event'}</button>
			{#if message}<p role="alert">{message}</p>{/if}
		</form>
	</details>
{/if}

<style>
	form {
		display: grid;
		gap: 0.5rem;
		margin-block: 0.75rem;
	}
	label {
		display: grid;
		gap: 0.2rem;
	}
	summary {
		cursor: pointer;
	}
</style>
