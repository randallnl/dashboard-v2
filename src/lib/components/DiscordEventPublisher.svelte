<script lang="ts">
	import { resolve } from '$app/paths';
	let {
		projectId,
		startDate,
		endDate,
		location,
		existingUrl,
		alreadyAnnounced,
		hasPoster,
		pending
	}: {
		projectId: string;
		startDate: string;
		endDate: string;
		location: string;
		existingUrl: string;
		alreadyAnnounced: boolean;
		hasPoster: boolean;
		pending: boolean;
	} = $props();
	let announced = $state(false);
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
			if (form.get('action') !== 'announce')
				for (const key of ['start', 'end']) {
					const date = new Date(`${form.get(key + 'Date')}T${form.get(key + 'Time')}`);
					form.set(key, date.toISOString());
				}
			if (hasPoster && !form.has('useCover')) form.set('omitCover', 'yes');
			form.set('projectId', projectId);
			const response = await fetch(resolve('/api/projects/discord'), {
				method: 'POST',
				body: form
			});
			const result = (await response.json()) as {
				url: string;
				announced: boolean;
				message?: string;
			};
			if (!response.ok) throw new Error(result.message || 'Could not create the Discord event.');
			savedUrl = result.url;
			announced = result.announced;
			message = result.message || '';
		} catch (cause) {
			message = cause instanceof Error ? cause.message : 'Could not create the Discord event.';
		} finally {
			busy = false;
		}
	}
</script>

{#if savedUrl || existingUrl}
	<a href={savedUrl || existingUrl} target="_blank" rel="noreferrer">Open Discord event ↗</a>
	{#if !alreadyAnnounced && !announced}
		<form onsubmit={publish}>
			<input type="hidden" name="action" value="announce" /><button disabled={busy}
				>Post event link to Discord channel</button
			>
		</form>
	{/if}
{:else if pending}
	<span>Publishing status pending. Check the server’s Events list.</span>
{:else}
	<details>
		<summary>Add to Discord events</summary>
		<form onsubmit={publish}>
			<p>
				Creating the event also posts its link to the Discord channel. Times use your device’s time
				zone.
			</p>
			{#if hasPoster}
				<label
					><span
						><input type="checkbox" name="useCover" checked /> Use public poster as the cover</span
					></label
				>
			{/if}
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
		</form>
	</details>
{/if}

{#if message}<p role="alert">{message}</p>{/if}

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
