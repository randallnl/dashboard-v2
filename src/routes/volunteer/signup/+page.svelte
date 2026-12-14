<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Volunteer sign-up · Queerlective</title></svelte:head>
<main id="main-content">
	<a href={resolve('/volunteer')}>← Volunteer opportunities</a>
	<section>
		<p class="eyebrow">Queerlective</p>
		<h1>Volunteer sign-up</h1>
		{#if data.stage === 'expired'}
			<h2>This link is no longer available</h2>
			<p>
				Open the most recent email or <a href={resolve('/volunteer/signup')}>request a new link</a>.
			</p>
		{:else if data.stage === 'confirm'}
			<h2>Confirm your email</h2>
			<p>
				Continue as <strong>{data.registration.name}</strong> with
				<strong>{data.registration.email}</strong>. We’ll create a Volunteer membership or sign you
				in to your existing account.
			</p>
			<form method="POST" action="?/confirm" use:enhance>
				<input type="hidden" name="token" value={data.token} />
				{#if form?.message}<p role="alert">{form.message}</p>{/if}
				<button>Verify email and continue</button>
				<a href={resolve('/volunteer/signup')}>Use another email</a>
			</form>
		{:else if form?.sent}
			<h2>Check your inbox</h2>
			<p>
				We sent a link to <strong>{form.email}</strong>. Open it within 15 minutes and confirm your
				email to finish signing up.
			</p>
			<a href={resolve('/volunteer/signup')}>Request another link</a>
		{:else}
			<p>
				Join Queerlective as a volunteer. Verify your email, then choose a task on the opportunities
				page. Creating an account won’t reserve a task.
			</p>
			<p>Already a member? <a href={resolve('/')}>Sign in</a> to choose a task.</p>
			<form method="POST" action="?/request" use:enhance>
				<input type="hidden" name="task" value={data.task} />
				{#if form?.message}<p role="alert">{form.message}</p>{/if}
				<label
					>Preferred name<input
						name="name"
						autocomplete="name"
						required
						maxlength="100"
						value={form?.values?.name ?? ''}
					/></label
				>
				<label
					>Email address<input
						type="email"
						name="email"
						autocomplete="email"
						required
						maxlength="254"
						value={form?.values?.email ?? ''}
					/></label
				>
				<label class="consent"
					><input type="checkbox" name="consent" required />I agree to create a Volunteer membership
					and share my name with signed-in project members when I sign up for a task.</label
				>
				<button type="submit">Send verification link</button>
			</form>
		{/if}
	</section>
</main>

<style>
	main {
		width: min(38rem, calc(100% - 2rem));
		margin: 2rem auto 4rem;
		line-height: 1.5;
	}
	section {
		overflow-wrap: anywhere;
		margin-top: 1rem;
		background: white;
		border: 1px solid #d8d1c5;
		border-radius: 1.25rem;
		padding: clamp(1rem, 4vw, 2rem);
	}
	h1,
	h2 {
		max-width: none;
		line-height: 1.1;
		font-size: clamp(2rem, 5vw, 2.65rem);
	}
	h2 {
		font-size: 1.4rem;
		margin-top: 1.5rem;
	}
	a {
		color: #194639;
		font-weight: 700;
	}
	form,
	label {
		display: grid;
		gap: 0.4rem;
		min-width: 0;
	}
	form {
		gap: 1rem;
		margin-top: 1.5rem;
		grid-template-columns: minmax(0, 1fr);
	}
	label {
		font-weight: 700;
	}
	input:not([type='checkbox']) {
		font: inherit;
		font-weight: 400;
		width: 100%;
		min-width: 0;
		border: 1px solid #a4afa5;
		border-radius: 0.5rem;
		padding: 0.7rem;
		background: white;
		color: inherit;
	}
	.consent {
		display: flex;
		align-items: flex-start;
		font-weight: 400;
	}
	.consent input {
		margin-top: 0.35rem;
	}
	button {
		background: #194639;
		color: white;
		border: 0;
		border-radius: 2rem;
		padding: 0.9rem;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}
	[role='alert'] {
		color: #913620;
	}
</style>
