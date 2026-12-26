<script lang="ts">
	import CollapsibleCommentText from '$lib/components/CollapsibleCommentText.svelte';
	import type { ProjectEventComment, ProjectEventSource } from '$lib/types/domain';
	import { onMount, tick } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';

	let {
		source,
		eventId,
		readOnly = false,
		onLoaded,
		anchorId = ''
	}: {
		source: ProjectEventSource;
		eventId: string;
		readOnly?: boolean;
		anchorId?: string;
		onLoaded?: (comments: ProjectEventComment[]) => void;
	} = $props();

	type Mention = { id: string; label: string; name?: string };
	type Grant = { id: string; name: string };
	let tagAccess = $state<Grant[] | undefined>();
	let comments = $state<ProjectEventComment[]>([]);
	let body = $state('');
	let loading = $state(true);
	let submitting = $state(false);
	let message = $state('');
	let showAllComments = $state(false);
	let suggestions = $state<Mention[]>([]);
	let selectedMentions = $state<Mention[]>([]);
	let commentTextarea = $state<HTMLTextAreaElement>();
	let suggestionRequest = 0;
	let suggestionTimer: ReturnType<typeof setTimeout> | undefined;
	const visibleComments = $derived(showAllComments ? comments : comments.slice(-5));
	const commentsId = $derived(`comments-${source}-${eventId}`);

	function dateLabel(value: string): string {
		const date = new Date(value);
		return Number.isNaN(date.getTime())
			? value
			: new Intl.DateTimeFormat('en-US', {
					dateStyle: 'medium',
					timeStyle: 'short'
				}).format(date);
	}

	async function load() {
		loading = true;
		const params = new SvelteURLSearchParams({ source, eventId });
		try {
			const responses = await Promise.all([fetch(`/api/events/comments?${params}`)]);
			const commentResult = (await responses[0].json()) as {
				comments?: ProjectEventComment[];
				tagAccess?: Grant[];
				message?: string;
			};
			if (!responses[0].ok) throw new Error(commentResult.message || 'Could not load comments.');
			comments = commentResult.comments ?? [];
			tagAccess = commentResult.tagAccess;
			onLoaded?.(comments);
		} catch (cause) {
			message = cause instanceof Error ? cause.message : 'Could not load comments.';
		} finally {
			loading = false;
		}
	}

	async function revoke(member: Grant) {
		if (
			!confirm(
				'Remove comment tag access for ' +
					member.name +
					'? Other project roles and Monday owner access will still apply.'
			)
		)
			return;
		const params = new SvelteURLSearchParams({ projectId: eventId, memberId: member.id });
		try {
			const result = await fetch('/api/projects/tag-access?' + params, { method: 'DELETE' });
			if (!result.ok) throw new Error();
			tagAccess = tagAccess?.filter((m) => m.id !== member.id);
			message = 'Comment tag access removed.';
		} catch {
			message = 'Could not remove access. Please try again.';
		}
	}

	async function submit() {
		if (!body.trim() || submitting) return;
		submitting = true;
		message = '';
		try {
			const response = await fetch('/api/events/comments', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					source,
					eventId,
					body,
					mentionIds: selectedMentions.map((member) => member.id)
				})
			});
			const result = (await response.json()) as {
				comment?: ProjectEventComment;
				skipped?: number;
				message?: string;
			};
			if (!response.ok || !result.comment) {
				throw new Error(result.message || 'Could not post comment.');
			}
			comments = [...comments, result.comment];
			onLoaded?.(comments);
			body = '';
			selectedMentions = [];
			suggestions = [];
			message = result.skipped
				? 'Comment posted. Some tagged members could not be notified because they do not have access.'
				: 'Comment posted.';
			if (tagAccess) await load();
		} catch (cause) {
			message = cause instanceof Error ? cause.message : 'Could not post comment.';
		} finally {
			submitting = false;
		}
	}

	function mentionQuery(value: string, caret: number): string {
		const match = value.slice(0, caret).match(/(?:^|\s)@([\p{L}\p{N}.' -]{1,40})$/u);
		return match?.[1]?.trim() ?? '';
	}

	function updateSuggestions() {
		selectedMentions = selectedMentions.filter((member) => body.includes(`@${member.label}`));
		const query = mentionQuery(body, commentTextarea?.selectionStart ?? body.length);
		const requestId = ++suggestionRequest;
		if (!query) {
			suggestions = [];
			return;
		}
		if (suggestionTimer) clearTimeout(suggestionTimer);
		suggestionTimer = setTimeout(async () => {
			const response = await fetch(
				`/api/members/mentions?q=${encodeURIComponent(query)}&projectTag=${tagAccess ? 1 : 0}`
			);
			if (!response.ok || requestId !== suggestionRequest) return;
			const result = (await response.json()) as {
				members?: Mention[];
			};
			suggestions = result.members ?? [];
		}, 180);
	}

	async function selectMention(member: Mention) {
		const caret = commentTextarea?.selectionStart ?? body.length;
		const before = body.slice(0, caret);
		const match = before.match(/(?:^|\s)@([\p{L}\p{N}.' -]{1,40})$/u);
		if (!match || match.index === undefined) return;
		const prefix = before.slice(0, match.index);
		const leadingSpace = match[0].startsWith(' ') ? ' ' : '';
		const inserted = `${leadingSpace}@${member.label} `;
		body = `${prefix}${inserted}${body.slice(caret)}`;
		if (!selectedMentions.some((candidate) => candidate.id === member.id)) {
			selectedMentions = [...selectedMentions, member];
		}
		suggestions = [];
		await tick();
		const nextCaret = prefix.length + inserted.length;
		commentTextarea?.focus();
		commentTextarea?.setSelectionRange(nextCaret, nextCaret);
	}

	async function revealMention() {
		const id = window.location.hash.slice(1);
		if (!anchorId || !id.startsWith('comment-') || !comments.some((c) => 'comment-' + c.id === id))
			return;
		showAllComments = true;
		await tick();
		const target = document.getElementById(id);
		if (!target) return;
		target.scrollIntoView({ block: 'center' });
		if (!readOnly)
			await fetch('/api/notifications/read', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ key: 'mention:' + id.slice(8) })
			}).catch(() => {});
	}
	onMount(() => {
		void load().then(revealMention);
		window.addEventListener('hashchange', revealMention);
		const refreshComments = (event: Event) => {
			const detail = event instanceof CustomEvent ? event.detail : null;
			if (
				!detail ||
				typeof detail !== 'object' ||
				(detail as { source?: unknown }).source !== source ||
				(detail as { eventId?: unknown }).eventId !== eventId
			)
				return;
			void load();
		};
		window.addEventListener('project-comments-changed', refreshComments);
		return () => {
			window.removeEventListener('hashchange', revealMention);
			window.removeEventListener('project-comments-changed', refreshComments);
		};
	});
</script>

<section class="item-comments" id={anchorId || undefined} aria-labelledby={commentsId}>
	<h4 id={commentsId}>
		Comments {#if !loading}<small>{comments.length}</small>{/if}
	</h4>
	{#if loading}
		<p>Loading comments…</p>
	{:else if comments.length}
		<ul>
			{#each visibleComments as comment (comment.id)}
				<li id={anchorId ? 'comment-' + comment.id : undefined}>
					<div>
						<strong>{comment.authorLabel}</strong>
						<time datetime={comment.createdAt}>{dateLabel(comment.createdAt)}</time>
					</div>
					{#if comment.mentionLabels.length}
						<p class="comment-mentions">
							{comment.mentionLabels.map((label) => `@${label}`).join(' ')}
						</p>
					{/if}
					<CollapsibleCommentText text={comment.body} />
				</li>
			{/each}
		</ul>
		{#if comments.length > 5}
			<button
				class="show-more-button"
				type="button"
				onclick={() => (showAllComments = !showAllComments)}
			>
				{showAllComments ? 'Show fewer comments' : `Show ${comments.length - 5} earlier comments`}
			</button>
		{/if}
	{:else}
		<p>No comments yet.</p>
	{/if}

	{#if tagAccess?.length}
		<details class="tag-access">
			<summary>Comment tag access ({tagAccess.length})</summary>
			{#each tagAccess as member (member.id)}
				<div>
					<span>{member.name}</span><button
						type="button"
						class="text-button"
						onclick={() => revoke(member)}>Remove access</button
					>
				</div>
			{/each}
		</details>
	{/if}
	{#if !readOnly}
		<form
			onsubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<label class="inline-mention-composer">
				<span>Add a comment</span>
				{#if tagAccess}<small
						>Members you @mention get project access, a dashboard notification and an email preview.</small
					>{/if}
				<textarea
					bind:this={commentTextarea}
					bind:value={body}
					oninput={() => {
						body = commentTextarea?.value ?? '';
						updateSuggestions();
					}}
					onkeyup={updateSuggestions}
					maxlength="2000"
					rows="3"
					placeholder="Write a comment. Type @ and a member’s name to tag them."
					aria-autocomplete="list"
					aria-controls={`mention-suggestions-${source}-${eventId}`}
					required></textarea>
				{#if suggestions.length}
					<div
						class="inline-mention-suggestions"
						id={`mention-suggestions-${source}-${eventId}`}
						role="listbox"
						aria-label="Matching members"
					>
						{#each suggestions as member (member.id)}
							<button
								type="button"
								role="option"
								aria-selected="false"
								onclick={() => selectMention(member)}
							>
								@{member.name || member.label}
							</button>
						{/each}
					</div>
				{/if}
			</label>
			{#if tagAccess && selectedMentions.length}
				<div class="pending-tags">
					{#each selectedMentions as member (member.id)}
						<button
							type="button"
							class="text-button"
							disabled={submitting}
							aria-label={'Remove tag for ' + (member.name || member.label)}
							onclick={() =>
								(selectedMentions = selectedMentions.filter((m) => m.id !== member.id))}
							>{member.name || member.label} ×</button
						>
					{/each}
				</div>
			{/if}
			<button type="submit" disabled={submitting || !body.trim()}>
				{submitting ? 'Posting…' : 'Post comment'}
			</button>
		</form>
	{/if}
	{#if message}<p role="status" class="calendar-message">{message}</p>{/if}
</section>

<style>
	.item-comments li:target {
		outline: 2px solid #b68324;
		outline-offset: 2px;
		border-radius: 0.6rem;
		background: #fff8e3;
		scroll-margin-top: 7rem;
	}
	.pending-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.pending-tags button {
		border: 1px solid #abcdba;
		border-radius: 1rem;
		background: #eef7ee;
		color: #194639;
		font-size: 0.8rem;
		padding: 0.3rem 0.6rem;
	}
	.tag-access {
		font-size: 0.86rem;
		color: #194639;
		margin: 0.8rem 0;
	}
	.tag-access summary {
		font-weight: 700;
		cursor: pointer;
	}
	.tag-access div {
		display: flex;
		align-items: center;
		gap: 1rem;
		justify-content: space-between;
		padding: 0.45rem 0;
	}
</style>
