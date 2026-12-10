<script lang="ts">
	import InventoryPicker from '$lib/components/InventoryPicker.svelte';
	import { requestCategories } from '$lib/inventory';
	let feedbackCategory = $state('');
	import { resolve } from '$app/paths';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { onDestroy, onMount } from 'svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const choices = {
		member: 'Member check-in & activity',
		guest: 'Guest pass',
		feedback: 'Feedback & requests'
	};
	type Mode = keyof typeof choices;
	let mode = $state<Mode | null>(null);
	let busy = $state(false);
	let saved = $state(false);
	let message = $state('');
	let timer: ReturnType<typeof setTimeout>;

	onMount(() => {
		const refresh = setInterval(() => {
			if (!mode && !document.hidden) void invalidateAll();
		}, 15 * 60_000);
		return () => clearInterval(refresh);
	});
	function dateLabel(date: string) {
		const parsed = new Date(date.slice(0, 10) + 'T12:00:00Z');
		return isNaN(parsed.getTime())
			? date
			: parsed.toLocaleDateString('en-US', {
					weekday: 'short',
					month: 'short',
					day: 'numeric',
					timeZone: 'UTC'
				});
	}
	function reset() {
		if (saved) void invalidateAll();
		clearTimeout(timer);
		mode = null;
		feedbackCategory = '';
		saved = false;
		message = '';
	}
	function restartTimer() {
		clearTimeout(timer);
		if (!mode || busy) return;
		const seconds = saved ? (mode === 'guest' ? 30 : 8) : 60;
		timer = setTimeout(reset, seconds * 1000);
	}
	onDestroy(() => clearTimeout(timer));
</script>

<svelte:head
	><title>CoLab Activity Station</title><meta name="robots" content="noindex" /></svelte:head
>
<svelte:window onpointerdown={restartTimer} onkeydown={restartTimer} oninput={restartTimer} />
<div class="station">
	<main id="main-content">
		<h1>CoLab Activity Station</h1>
		{#if !mode}
			<section aria-label="Choose an activity">
				{#each Object.entries(choices) as [key, label] (key)}
					<button
						onclick={() => {
							mode = key as Mode;
							restartTimer();
						}}>{label}</button
					>
				{/each}
				<a class="inventory-link" href={resolve('/kiosk/inventory') + '?from=kiosk'}
					>Find tools & materials</a
				>
			</section>
		{:else if saved}
			<section aria-live="polite">
				{#if mode === 'guest'}
					<h2>Guest pass recorded</h2>
					<p>Scan to make your day pass donation.</p>
					<img
						width="240"
						height="240"
						alt="QR code for queerlective.com"
						src="https://api.qrserver.com/v1/create-qr-code/?size=500x500&amp;data=https%3A%2F%2Fqueerlective.com"
					/>
					<span>queerlective.com</span>
				{:else}
					<h2>{mode === 'member' ? 'Activity logged' : 'Feedback received'}</h2>
				{/if}
				{#if message}<p>{message}</p>{/if}
				<button onclick={reset}>Done</button>
			</section>
		{:else}
			<form
				method="POST"
				autocomplete="off"
				use:enhance={({ cancel }) => {
					if (busy) {
						cancel();
						return;
					}
					busy = true;
					clearTimeout(timer);
					return ({ result }) => {
						busy = false;
						saved = result.type === 'success' && result.data?.saved === true;
						message =
							result.type === 'success' ? String(result.data?.notice ?? '') : result.type === 'failure'
								? String(result.data?.message)
								: 'Could not confirm your submission. Please check with a CoLab admin.';
						restartTimer();
					};
				}}
			>
				<h2>{choices[mode]}</h2>
				<fieldset disabled={busy}>
					{#if mode === 'member' || mode === 'guest'}<small>Recent activity shows your first name and last initial.</small>{/if}
					<input type="hidden" name="mode" value={mode} />
					{#if mode === 'guest'}
						<label>Name<input name="name" maxlength="120" required /></label>
						<label>Email<input type="email" name="email" maxlength="254" required /></label>
					{:else}
						{#if !data.members.length}<p>
								Member list unavailable. Choose “I am not listed” to continue.
							</p>{/if}
						<label
							>Name<select name="memberId" required>
								<option value="">Select your name</option>
								{#each data.members as member (member.id)}
									<option value={member.id}>{member.label}</option>
								{/each}
								<option value="Not Listed">I am not listed</option>
							</select></label
						>
					{/if}
					{#if mode === 'member'}
						<fieldset class="activities">
							<legend>Activities</legend>
							<p>Select all that apply, or leave blank to check in.</p>
							{#each data.activities as activity (activity)}
								<label><input type="checkbox" name="activity" value={activity} />{activity}</label>
							{/each}
						</fieldset>
					{:else if mode === 'feedback'}
						<label
							>Category
							<select name="activity" required bind:value={feedbackCategory}>
								<option value="">Choose a category</option>
								{#each data.feedbackTypes as category (category)}
									<option value={category}>{category}</option>
								{/each}
							</select>
						</label>
						{#if feedbackCategory.endsWith('Announcement')}
							<p>Your announcement will be visible to everyone who uses the kiosk.</p>
						{/if}
						{#if requestCategories.includes(feedbackCategory)}
							{#if data.inventory.length}
								{#key feedbackCategory}<InventoryPicker items={data.inventory} />{/key}
							{:else}<p>Catalog unavailable. Include the item name in your request.</p>{/if}
						{/if}
					{/if}
					<label
						>{mode === 'feedback'
							? 'Announcement or request details'
							: mode === 'member'
								? 'Activity details (include what you organized)'
								: 'What are you using the space for today? (optional)'}
						<textarea name="notes" rows="3" maxlength="4000" required={mode === 'feedback'}
						></textarea>
					</label>
					{#if message}<p role="alert">{message}</p>{/if}
					<div>
						<button type="button" onclick={reset}>Back</button><button type="submit"
							>{busy ? 'Submitting…' : 'Submit'}</button
						>
					</div>
				</fieldset>
			</form>
		{/if}
	</main>
	<div class="announcements">
	<aside class="board" aria-label="Recent announcements">
		<h2>Recent announcements</h2>
		{#await data.announcements}<p>Loading announcements…</p>
		{:then entries}
			{#if entries === null}<p>Couldn’t load announcements.</p>
			{:else}
				{#each entries as item}
					<article>
						{#if item.date}<time datetime={item.date.slice(0, 10)}>{dateLabel(item.date)}</time
							>{/if}<strong>{item.label}</strong>
						<p>{item.body}</p>
					</article>
				{:else}<p>No announcements yet.</p>{/each}
			{/if}
		{/await}
	</aside>
	<aside class="board" aria-labelledby="kiosk-activity-title">
		<h2 id="kiosk-activity-title">Recent CoLab activity</h2>
		{#await data.recentActivity}<p>Loading activity…</p>
		{:then entries}
			{#if entries === null}<p>Couldn’t load recent activity.</p>
			{:else}
				{#each entries as entry (entry.id)}
					<article>
						<strong>{entry.kind}{entry.vendor ? ' · ' + entry.vendor : ''}</strong>
						<p>{entry.summary}</p><small>By {entry.actor}</small>
						<time datetime={entry.created_at}>{new Date(entry.created_at).toLocaleString('en-US', {month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'})}</time>
					</article>
				{:else}<p>No CoLab activity yet.</p>{/each}
			{/if}
		{/await}
	</aside>
	</div>
	<aside class="board events" aria-label="Upcoming events">
		<h2>Upcoming events</h2>
		{#await data.events}<p>Loading events…</p>
		{:then entries}
			{#if entries === null}<p>Couldn’t load events.</p>
			{:else}
				{#each entries as item}
					<article>
						{#if item.date}<time datetime={item.date.slice(0, 10)}>{dateLabel(item.date)}</time
							>{/if}<strong>{item.title}</strong>{#if item.location}<p>{item.location}</p>{/if}
					</article>
				{:else}<p>No upcoming CoLab events.</p>{/each}
			{/if}
		{/await}
	</aside>
</div>

<style>
	.inventory-link {
		padding: 1rem;
		border: 1px solid #75937e;
		border-radius: 0.6rem;
		background: #edf3ec;
		color: #194639;
		text-align: center;
		font-size: 1.1rem;
		font-weight: 700;
	}
	.announcements {display:grid; gap:1rem; min-width:0;}
	.board {
		min-width: 0;
		overflow-wrap: anywhere;
		background: #edf3ec;
		color: #194639;
		border-radius: 1rem;
		padding: 1rem;
	}
	.board h2 {
		font-size: 1.2rem;
	}
	.board article {
		display: grid;
		gap: 0.35rem;
		padding: 0.8rem;
		margin-top: 0.7rem;
		background: white;
		border-radius: 0.65rem;
	}
	.board time {
		font-size: 0.9rem;
		color: #416452;
	}
	.board p {
		margin: 0.3rem 0;
		white-space: pre-line;
	}
	main {
		min-width: 0;
	}
	@media (min-width: 64rem) {
		.station {
			grid-template-columns: minmax(0, 1fr) min(48vw, 38rem) minmax(0, 1fr);
		}
		main {
			grid-area: 1/2;
		}
		.announcements {
			grid-area: 1/1;
		}
		.events {
			grid-area: 1/3;
		}
		.board {
			max-height: 86vh;
			overflow: auto;
		}
	}
	@media (max-width: 63.999rem) {
		.station {
			max-width: 38rem;
		}
	}
	.station {
		display: grid;
		gap: 1rem;
		align-items: start;
		width: min(86rem, calc(100% - 2rem));
		margin: clamp(1rem, 6vh, 4rem) auto;
	}
	h1,
	h2 {
		max-width: none;
		margin: 0;
		letter-spacing: -0.03em;
	}
	h1 {
		font-size: clamp(1.6rem, 4vw, 2.3rem);
		margin-bottom: 1rem;
	}
	h2 {
		font-size: 1.35rem;
	}
	form,
	section,
	fieldset,
	label {
		display: grid;
		gap: 1rem;
	}
	form,
	section {
		padding: clamp(1.2rem, 4vw, 2rem);
		background: #fffdf8;
		border: 1px solid #c9d5cb;
		border-radius: 1rem;
	}
	fieldset {
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	label {
		gap: 0.4rem;
		font-weight: 700;
		min-width: 0;
	}
	input,
	select,
	textarea,
	button {
		width: 100%;
		min-width: 0;
		font: inherit;
		padding: 0.85rem;
		border-radius: 0.6rem;
		border: 1px solid #75937e;
	}
	button {
		background: #194639;
		color: white;
		font-size: 1.1rem;
		font-weight: 700;
		cursor: pointer;
	}
	button[type='button'] {
		background: #edf3ec;
		color: #194639;
	}
	section button {
		padding: 1.25rem;
	}
	div {
		display: flex;
		gap: 0.75rem;
	}
	img {
		max-width: 100%;
		height: auto;
	}
	p {
		margin: 0;
	}
	.activities {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
		gap: 0.5rem;
	}
	.activities legend {
		font-weight: 700;
		margin-bottom: 0.4rem;
	}
	.activities p {
		grid-column: 1 / -1;
		font-size: 0.88rem;
	}
	.activities label {
		display: flex;
		align-items: center;
		padding: 0.6rem;
		min-height: 2.8rem;
		border: 1px solid #c9d5cb;
		border-radius: 0.6rem;
		cursor: pointer;
		font-size: 0.9rem;
	}
	.activities label:has(:checked) {
		background: #e1ece2;
		border-color: #194639;
	}
	.activities input {
		flex: none;
		width: 1.15rem;
		height: 1.15rem;
		margin: 0;
		padding: 0;
		accent-color: #194639;
	}
</style>
