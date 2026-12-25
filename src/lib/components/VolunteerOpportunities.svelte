<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { Opportunity } from '$lib/server/volunteer-tasks';
	let {
		opportunities,
		signedIn,
		compact = false,
		readOnly = false
	}: {
		opportunities: Opportunity[];
		signedIn: boolean;
		compact?: boolean;
		readOnly?: boolean;
	} = $props();
	let pending = $state('');
	let mine = $state(false);
	const joined = $derived(opportunities.filter((task) => task.signed_up));

	function date(value: string) {
		return new Date(value + 'T12:00:00Z').toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		});
	}
</script>

<section class:compact aria-labelledby="opportunities-title">
	<div class="welcome">
		<div>
			{#if !compact}<p class="eyebrow">Queerlective</p>{/if}
			<h1 id="opportunities-title">Volunteer opportunities</h1>
			<p class="intro">
				Choose a task that fits your schedule. Each sign-up is for one task, so you can help with
				just one part of a project or take on several.
			</p>
			{#if signedIn}
				<p class="intro">
					Your name will appear on the project’s task list for signed-in members. If your plans
					change, you can withdraw here.
				</p>
				{#if readOnly}<p>Sign-ups are disabled while viewing another member’s dashboard.</p>{/if}
			{:else}
				<p class="intro">
					New here? <a href={resolve('/volunteer/signup')}>Create a volunteer account</a> with your
					email. Already a member? <a href={resolve('/')}>Sign in</a> to choose a task.
				</p>
			{/if}
		</div>
		<div class="photos">
			<img
				src="/images/volunteer-portrait.jpg"
				width="600"
				height="750"
				alt="Three people smiling together with a portrait at a Queerlective art booth"
			/>
			<img
				src="/images/volunteer-flowers.jpg"
				width="600"
				height="901"
				alt="Colorful painted flowers lining a path at an outdoor event"
			/>
		</div>
	</div>
	{#if signedIn}<div class="filters">
			<button aria-pressed={!mine} onclick={() => (mine = false)}
				>All tasks ({opportunities.length})</button
			>
			<button aria-pressed={mine} onclick={() => (mine = true)}
				>My sign-ups ({joined.length})</button
			>
		</div>
	{/if}
	{#if page.form?.message && !page.form?.taskId}<p role="alert">{page.form.message}</p>{/if}
	<div class="list">
		{#each mine ? joined : opportunities as task (task.project_id + '-' + task.task_id)}
			<article id={'task-' + task.task_id} class:joined={task.signed_up === 1}>
				<div class="badges">
					{#if task.signed_up}<span>✓ You’re signed up</span>{/if}
					{#if task.due_date}<span>Due {date(task.due_date)}</span>{/if}
				</div>
				<h2>{task.title}</h2>
				<strong>What you’ll do</strong>
				<p class="description">{task.description}</p>
				{#if task.commitment}<div><b>Time commitment</b><br />{task.commitment}</div>{/if}
				{#if task.skills}<div><b>Helpful skills or supplies</b><br />{task.skills}</div>{/if}
				<footer>
					<small>Project</small>
					<strong>{task.project_title}</strong>
					{#if task.date_value}<div>
							Project dates · {date(
								task.date_value
							)}{#if task.end_date_value && task.end_date_value !== task.date_value}
								– {date(task.end_date_value)}{/if}
						</div>{/if}
					{#if task.location}<div>Location · {task.location}</div>{/if}
				</footer>
				<div>
					{task.signup_count === 0
						? 'Be the first to sign up'
						: task.signup_count === 1
							? '1 volunteer signed up'
							: task.signup_count + ' volunteers signed up'}
				</div>
				{#if signedIn && !readOnly}
					<form
						method="POST"
						action="?/taskSignup"
						use:enhance={() => {
							pending = task.task_id;
							return async ({ update }) => {
								try {
									await update();
								} finally {
									pending = '';
								}
							};
						}}
					>
						<input type="hidden" name="taskId" value={task.task_id} />
						<input type="hidden" name="projectId" value={task.project_id} />
						<button
							class:withdraw={task.signed_up === 1}
							disabled={!!pending}
							name="intent"
							value={task.signed_up ? 'withdraw' : 'join'}
						>
							{pending === task.task_id
								? 'Saving…'
								: task.signed_up
									? 'Withdraw from task'
									: 'Sign up for this task'}
						</button>
					</form>
					{#if page.form?.taskId === task.task_id && page.form?.projectId === task.project_id}<div
							role="status"
						>
							{page.form.message}
						</div>{/if}
				{/if}
				{#if signedIn}
					<a href={resolve('/items/[source]/[id]', { source: 'project', id: task.project_id })}
						>View full project →</a
					>
				{:else}
					<a
						class="register"
						href={resolve(`/volunteer/signup?task=${encodeURIComponent(task.task_id)}`)}
						>New volunteer sign-up →</a
					>
					<a href={resolve('/')}>Member sign-in</a>
				{/if}
			</article>
		{:else}<p>
				{mine
					? 'You have no active sign-ups. Select All tasks to find a way to help.'
					: 'There are no open volunteer tasks right now. Check back for new ways to help.'}
			</p>{/each}
	</div>
</section>

<style>
	.compact .welcome {
		margin-bottom: 1rem;
		gap: clamp(1rem, 3vw, 2rem);
	}
	.compact h1 {
		margin: 0 0 0.75rem;
		font-size: clamp(1.55rem, 3vw, 2rem);
		line-height: 1.15;
	}
	.compact .intro {
		margin: 0.5rem 0 0;
	}
	.compact .filters {
		margin: 1rem 0;
	}
	.compact article {
		padding: clamp(1rem, 2vw, 1.4rem);
	}
	@media (min-width: 45.01rem) {
		.compact .welcome {
			grid-template-columns: minmax(0, 1fr) min(32%, 19rem);
		}
	}

	.welcome {
		display: grid;
		grid-template-columns: minmax(0, 1fr) min(38%, 26rem);
		align-items: center;
		gap: 2rem;
		margin-bottom: 2rem;
	}
	.welcome .intro:last-child {
		margin-bottom: 0;
	}
	.photos {
		display: flex;
		align-items: center;
		padding: 0.75rem 4% 1rem 2%;
	}
	.photos img {
		display: block;
		width: 55%;
		height: auto;
		aspect-ratio: 4/5;
		object-fit: cover;
		border: 0.38rem solid white;
		border-radius: 0.7rem;
		box-shadow: 0 0.25rem 0.9rem #30291a26;
		transform: rotate(-4deg);
		position: relative;
		z-index: 1;
	}
	.photos img + img {
		width: 50%;
		margin-left: -5%;
		transform: rotate(5deg);
		z-index: 0;
	}
	@media (max-width: 45rem) {
		.welcome {
			grid-template-columns: 1fr;
			gap: 1rem;
			margin-bottom: 1.25rem;
		}
		.photos {
			padding: 0.25rem 2%;
			gap: 0.6rem;
		}
		.photos img,
		.photos img + img {
			width: calc(50% - 0.3rem);
			height: clamp(7rem, 34vw, 10rem);
			margin: 0;
			transform: rotate(-2deg);
			object-position: center 38%;
			border-width: 0.25rem;
		}
		.photos img + img {
			transform: rotate(2deg);
			object-position: center 48%;
		}
	}

	.intro {
		max-width: 68ch;
		line-height: 1.55;
		margin: 0.6rem 0 1.2rem;
	}
	.badges,
	.filters {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.badges:empty {
		display: none;
	}
	.filters {
		margin: 1.4rem 0;
	}
	a.register {
		text-decoration: none;
		color: white;
	}
	button,
	a.register {
		padding: 0.65rem 1rem;
		font: inherit;
		font-weight: 700;
		background: #194639;
		color: white;
		border: 1px solid #194639;
		border-radius: 2rem;
		cursor: pointer;
	}
	button[aria-pressed='false'],
	button.withdraw {
		color: #194639;
		background: white;
	}
	button:disabled {
		opacity: 0.65;
		cursor: wait;
	}
	article.joined {
		border: 2px solid #34745d;
	}
	footer small {
		display: block;
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	h1 {
		font-size: clamp(2rem, 5vw, 3rem);
		max-width: none;
		margin: 0.4rem 0 1.5rem;
	}
	.list {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 30rem), 1fr));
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
		max-width: none;
		width: 100%;
		line-height: 1.2;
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
