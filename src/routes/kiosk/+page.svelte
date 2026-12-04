<script lang="ts">
	import { enhance } from '$app/forms';
	import { onDestroy } from 'svelte';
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

	function reset() {
		clearTimeout(timer);
		mode = null;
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
						result.type === 'failure'
							? String(result.data?.message)
							: 'Could not confirm your submission. Please check with a CoLab admin.';
					restartTimer();
				};
			}}
		>
			<h2>{choices[mode]}</h2>
			<fieldset disabled={busy}>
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
					<label
						>Activity<select name="activity">
							{#each data.activities as activity (activity)}<option value={activity}
									>{activity}</option
								>{/each}
						</select></label
					>
				{/if}
				<label
					>{mode === 'feedback'
						? 'What can we improve or help with?'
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

<style>
	main {
		width: min(38rem, calc(100% - 2rem));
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
</style>
