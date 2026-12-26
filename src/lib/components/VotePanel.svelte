<script lang="ts">
	import { withEventTime } from '$lib/event-time';
	import { page } from '$app/state';
	import ContentState from '$lib/components/ContentState.svelte';
	import type { Vote } from '$lib/types/domain';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';

	type EligibleVote = Vote & {
		archivedAt?: string;
		hasVoted: boolean;
		recordedResponse: string;
		recordedComment: string;
		submissions: VoteSubmission[];
	};
	type VoteSubmission = {
		id: string;
		memberId: string;
		memberName: string;
		response: string;
		comment: string;
	};
	const objection = "Don't Approve(With Comment)";
	const choices = [
		{ value: 'Approve', label: 'Approve', countLabel: 'Approval', icon: '✓', tone: 'yes' },
		{ value: objection, label: 'Don’t approve', countLabel: 'Objection', icon: '!', tone: 'no' },
		{ value: 'Abstain', label: 'Abstain', countLabel: 'Abstention', icon: '–', tone: 'neutral' }
	];

	function motionStatus(vote: EligibleVote, paused: boolean) {
		if (archived) return 'Archived';
		if (paused) return 'Approval paused';
		if (vote.id.startsWith('community:') && !vote.deadline) return 'Awaiting notifications';
		if (vote.hasVoted) return 'Voted';
		if (vote.id.startsWith('community:') || vote.id.startsWith('equipment:')) return 'Consent vote';
		return 'Open';
	}

	function eventLabel(vote: Vote) {
		if (!vote.eventDate) return '';
		const date = new Date(vote.eventDate + 'T00:00:00Z');
		if (!Number.isFinite(date.getTime())) return vote.eventDate;
		return withEventTime(
			date.toLocaleDateString('en-US', {
				weekday: 'short',
				month: 'short',
				day: 'numeric',
				year: 'numeric',
				timeZone: 'UTC'
			}),
			vote.eventStartAt
		);
	}

	let { isAdmin = false, readOnly = false }: { isAdmin?: boolean; readOnly?: boolean } = $props();

	let votes = $state<EligibleVote[]>([]);
	let responses = $state<Record<string, string>>({});
	let comments = $state<Record<string, string>>({});
	let submitting = $state('');
	let loading = $state(true);
	let message = $state('');
	let failed = $state(false);
	let showAllVotes = $state(false);
	let archived = $state(false);
	let archiving = $state('');
	let notifyingDiscord = $state(false);
	let notifyingMotion = $state('');
	let retryingEmail = $state('');
	const busy = $derived(
		Boolean(
			archiving || retryingEmail || notifyingDiscord || notifyingMotion || submitting || loading
		)
	);
	const expandedVotedVotes = new SvelteSet<string>();
	const selected = $derived(page.url.searchParams.get('motion'));
	const ordered = $derived(
		archived
			? votes
			: [...votes].sort(
					(a, b) =>
						Number(b.id === selected) - Number(a.id === selected) ||
						Number(b.id.startsWith('community:')) - Number(a.id.startsWith('community:'))
				)
	);
	const visibleVotes = $derived(showAllVotes ? ordered : ordered.slice(0, 4));

	function toggleVotedDetails(voteId: string) {
		if (expandedVotedVotes.has(voteId)) expandedVotedVotes.delete(voteId);
		else expandedVotedVotes.add(voteId);
	}

	function deadlineLabel(value: string): string {
		const date = new Date(value);
		if (Number.isNaN(date.getTime())) return value;
		return new Intl.DateTimeFormat(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: 'numeric',
			minute: '2-digit',
			timeZoneName: 'short'
		}).format(date);
	}

	async function notifyDiscord() {
		notifyingDiscord = true;
		message = '';
		try {
			const response = await fetch('/api/admin/votes/notify', { method: 'POST' });
			const result = (await response.json()) as {
				posted?: number;
				failed?: number;
				message?: string;
			};
			if (!response.ok) throw new Error(result.message || 'Could not send vote notifications.');
			failed = Boolean(result.failed);
			message = result.message || 'Discord notifications checked.';
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not send vote notifications.';
		} finally {
			notifyingDiscord = false;
		}
	}

	async function notifySpecificMotion(vote: EligibleVote) {
		if (
			!window.confirm(`Send “${vote.question}” to Discord now? It may be posted more than once.`)
		) {
			return;
		}
		notifyingMotion = vote.id;
		message = '';
		try {
			const response = await fetch('/api/admin/votes/notify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ voteId: vote.id })
			});
			const result = (await response.json()) as { failed?: number; message?: string };
			if (!response.ok) throw new Error(result.message || 'Could not send this motion to Discord.');
			failed = Boolean(result.failed);
			message = result.message || 'Motion sent to Discord.';
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not send this motion to Discord.';
		} finally {
			notifyingMotion = '';
		}
	}

	async function retryEmails(vote: EligibleVote) {
		if (
			!window.confirm(
				`Send missing proposal emails for “${vote.question}” to CoLab members and admins? This skips previously sent emails and leaves Discord unchanged.`
			)
		)
			return;
		retryingEmail = vote.id;
		message = '';
		try {
			const response = await fetch('/api/admin/votes/notify', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ voteId: vote.id, retryEmails: true })
			});
			const result = (await response.json()) as { failed?: number; message?: string };
			if (!response.ok) throw new Error(result.message || 'Could not retry proposal emails.');
			await load();
			if (!failed) {
				failed = Boolean(result.failed);
				message = result.message || 'Proposal emails checked.';
			}
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not retry proposal emails.';
		} finally {
			retryingEmail = '';
		}
	}

	async function archive(vote: EligibleVote) {
		if (
			!window.confirm(
				`Archive “${vote.question}”? This closes voting and stops future notifications and automatic approval. The original item and recorded votes will be kept.`
			)
		)
			return;
		archiving = vote.id;
		message = '';
		try {
			const response = await fetch('/api/admin/votes/archive', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ voteId: vote.id })
			});
			if (!response.ok)
				throw new Error(
					((await response.json()) as { message?: string }).message ||
						'Could not archive this motion.'
				);
			votes = votes.filter((item) => item.id !== vote.id);
			window.dispatchEvent(new Event('motion-archived'));
			failed = false;
			message = 'Motion archived.';
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not archive this motion.';
		} finally {
			archiving = '';
		}
	}

	async function load() {
		message = '';
		votes = [];
		showAllVotes = false;
		loading = true;
		try {
			const response = await fetch(archived ? '/api/votes?archived=1' : '/api/votes');
			const result = (await response.json()) as { votes?: EligibleVote[]; message?: string };
			if (!response.ok) throw new Error(result.message || 'Could not load votes.');
			votes = result.votes ?? [];
			failed = false;
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not load votes.';
		} finally {
			loading = false;
		}
	}

	async function submit(vote: EligibleVote) {
		const responseValue = responses[vote.id] ?? '';
		if (!responseValue) {
			failed = true;
			message = 'Choose a response before submitting.';
			return;
		}
		submitting = vote.id;
		message = '';
		try {
			const response = await fetch('/api/votes/submit', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					voteId: vote.id,
					response: responseValue,
					comment: comments[vote.id] ?? ''
				})
			});
			const result = (await response.json()) as {
				response?: string;
				message?: string;
				submission?: VoteSubmission;
			};
			if (!response.ok) throw new Error(result.message || 'Could not record your vote.');
			votes = votes.map((candidate) =>
				candidate.id === vote.id
					? {
							...candidate,
							hasVoted: true,
							recordedResponse: result.response || responseValue,
							recordedComment: comments[vote.id] ?? '',
							submissions: result.submission
								? [...candidate.submissions, result.submission]
								: candidate.submissions
						}
					: candidate
			);
			failed = false;
			message = `Your response to “${vote.question}” was recorded.`;
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not record your vote.';
		} finally {
			submitting = '';
		}
	}

	onMount(load);
</script>

<section class="vote-panel" id="votes" aria-labelledby="votes-title">
	<div class="section-heading">
		<div>
			<p class="eyebrow">Community decisions</p>
			<h2 id="votes-title">{archived ? 'Archived motions' : 'Open motions'}</h2>
		</div>
		<p>
			{archived
				? 'Voting is closed. Recorded responses are available below.'
				: 'Each member may respond once. Objections require a comment.'}
		</p>
	</div>
	{#if isAdmin && !readOnly}
		<div class="vote-admin-actions">
			<button
				type="button"
				onclick={() => {
					archived = !archived;
					void load();
				}}
				disabled={busy}>{archived ? 'Back to open motions' : 'View archive'}</button
			>
			{#if !archived}
				<button type="button" onclick={notifyDiscord} disabled={busy}>
					{notifyingDiscord ? 'Sending…' : 'Send new motions to Discord'}
				</button>
				<small>Previously announced motions will not be posted again.</small>{/if}
		</div>
	{/if}

	{#if message}
		<p class="vote-message" class:error={failed} role={failed ? 'alert' : 'status'}>{message}</p>
	{/if}
	{#if readOnly}
		<p class="vote-message">Voting is disabled in administrator member view.</p>
	{/if}

	{#if loading}
		<ContentState
			kind="loading"
			title="Loading motions"
			message="Checking current community votes."
		/>
	{:else if failed && votes.length === 0}
		<ContentState kind="error" title="Votes unavailable" {message} onretry={load} />
	{:else if votes.length === 0}
		<ContentState
			kind="empty"
			title={archived ? 'No archived motions' : 'No open motions'}
			message={archived
				? 'Archived motions will appear here.'
				: 'There is nothing to vote on right now.'}
		/>
	{:else}
		<div class="vote-list">
			{#each visibleVotes as vote (vote.id)}
				{@const detailsExpanded = !vote.hasVoted || expandedVotedVotes.has(vote.id)}
				{@const community = vote.id.startsWith('community:')}
				{@const consent = vote.type === 'Consent Vote'}
				{@const counts = choices.map(
					(choice) => vote.submissions.filter((entry) => entry.response === choice.value).length
				)}
				{@const paused = consent && !archived && counts[1] > 0}
				<article class:paused class:archived>
					<div class="vote-meta">
						<span
							>{community
								? 'Community event'
								: vote.id.startsWith('equipment:')
									? 'Equipment request'
									: vote.type}</span
						>
						<strong>{motionStatus(vote, paused)}</strong>
					</div>
					<h3>
						{#if vote.titleUrl}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a class="vote-title-link" href={vote.titleUrl}>{vote.question}</a>
						{:else}
							{vote.question}
						{/if}
					</h3>
					{#if vote.submittedBy}<div class="organizer">
							Submitted by <strong>{vote.submittedBy}</strong>
						</div>{/if}
					{#if vote.eventDate || vote.eventLocation}
						<div class="event-info">
							<svg
								width="17"
								height="17"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								aria-hidden="true"
								><rect x="3" y="5" width="18" height="16" rx="3" /><path
									d="M3 10h18M8 2v6M16 2v6"
								/></svg
							>
							<span>{[eventLabel(vote), vote.eventLocation].filter(Boolean).join(' · ')}</span>
						</div>
					{/if}
					{#if vote.archivedAt || (!archived && vote.deadline)}
						<div class="deadline">
							<svg
								width="16"
								height="16"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 6v6l4 2" /></svg
							>
							<time datetime={vote.archivedAt || vote.deadline}
								>{vote.archivedAt ? 'Archived' : 'Voting closes'}
								{deadlineLabel(vote.archivedAt || vote.deadline)}</time
							>
						</div>
					{/if}
					{#if !archived && consent}
						<div class="consent-rule">
							{#if paused}An objection has paused automatic approval.
							{:else if community && !vote.deadline}The 48-hour review starts after notifications go
								out. One objection pauses approval.
							{:else}Automatic approval after 48 hours unless someone objects.{/if}
							{#if community && !paused}
								No response needed if you have no objection.{/if}
						</div>
					{/if}
					<div class="tally">
						{#each choices as choice, i (choice.value)}
							<div class={choice.tone}>
								<b><span aria-hidden="true">{choice.icon}</span> {counts[i]}</b
								>{choice.countLabel}{counts[i] === 1 ? '' : 's'}
							</div>
						{/each}
					</div>
					{#if vote.hasVoted}
						<div class="recorded-vote recorded-vote-heading">
							<span class="recorded-pill"
								>Your vote: {(vote.recordedResponse === objection
									? 'Don’t approve'
									: vote.recordedResponse) || 'Recorded'}</span
							>
							<button
								type="button"
								class="vote-details-toggle"
								onclick={() => toggleVotedDetails(vote.id)}
								aria-expanded={detailsExpanded}
							>
								{detailsExpanded ? 'Hide vote details' : 'Show vote details'}
							</button>
						</div>
					{/if}
					{#if detailsExpanded}
						{#if vote.details}<p>{vote.details}</p>{/if}
						{#if vote.linkUrl}
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a class="vote-resource-link" href={vote.linkUrl} target="_blank" rel="noreferrer">
								{vote.linkLabel || 'View related link'} ↗
							</a>
						{/if}
						{#if vote.hasVoted && vote.recordedComment}
							<p class="recorded-comment">Your comment: {vote.recordedComment}</p>
						{/if}
					{/if}
					{#if !archived && !vote.hasVoted}
						<div class="vote-form">
							<fieldset disabled={busy || readOnly}>
								<legend>Your response</legend>
								<div class="response-options">
									{#each choices as choice (choice.value)}
										<label class={choice.tone}>
											<input
												type="radio"
												name={'response-' + vote.id}
												value={choice.value}
												bind:group={responses[vote.id]}
											/>
											{choice.label}
										</label>
									{/each}
								</div>
							</fieldset>
							{#if responses[vote.id] === objection}
								<label>
									<span>Required comment</span>
									<textarea bind:value={comments[vote.id]} rows="3" required></textarea>
								</label>
							{/if}
							<button
								type="button"
								onclick={() => submit(vote)}
								disabled={busy ||
									readOnly ||
									!responses[vote.id] ||
									(responses[vote.id] === objection && !comments[vote.id]?.trim())}
							>
								{submitting === vote.id ? 'Recording…' : readOnly ? 'View only' : 'Vote now'}
							</button>
						</div>
					{/if}
					{#if detailsExpanded && vote.submissions.length}
						<details class="vote-summary" open={paused}>
							<summary>Responses and comments ({vote.submissions.length})</summary>
							<ul>
								{#each vote.submissions as submission (submission.id)}
									<li>
										<div>
											<strong>{submission.memberName}</strong>
											<span
												>{submission.response === objection
													? 'Don’t approve'
													: submission.response || 'Recorded'}</span
											>
										</div>
										{#if submission.comment}<p>{submission.comment}</p>{/if}
									</li>
								{/each}
							</ul>
						</details>
					{/if}
					{#if isAdmin && !readOnly && !archived}
						<footer class="motion-tools">
							{#if vote.id.startsWith('community:') && !vote.deadline}
								<button
									type="button"
									class="vote-discord-button"
									disabled={busy}
									onclick={() => retryEmails(vote)}
								>
									{retryingEmail === vote.id ? 'Sending emails…' : 'Retry missing emails'}
								</button>
							{/if}
							<button
								type="button"
								class="vote-discord-button archive-button"
								disabled={busy}
								onclick={() => archive(vote)}
								>{archiving === vote.id ? 'Archiving…' : 'Archive motion'}</button
							>
							<button
								type="button"
								class="vote-discord-button"
								onclick={() => notifySpecificMotion(vote)}
								disabled={busy}
							>
								{notifyingMotion === vote.id ? 'Sending…' : 'Send this motion to Discord'}
							</button>
						</footer>
					{/if}
				</article>
			{/each}
		</div>
		{#if votes.length > 4}
			<button class="show-more-button" type="button" onclick={() => (showAllVotes = !showAllVotes)}>
				{showAllVotes ? 'Show fewer motions' : `Show ${votes.length - 4} more motions`}
			</button>
		{/if}
	{/if}
</section>

<style>
	.vote-discord-button.archive-button {
		background: white;
		color: #60411f;
		border-color: #ae895f;
		margin-right: 0.5rem;
	}
	.vote-discord-button.archive-button:hover {
		background: #fff2da;
	}
</style>
