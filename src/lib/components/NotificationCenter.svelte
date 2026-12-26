<script lang="ts">
	import { votePath } from '$lib/community-consent';
	import type { Shift, UpcomingProjectAssignment, Vote } from '$lib/types/domain';
	import { onMount } from 'svelte';

	type EligibleVote = Vote & { hasVoted: boolean };
	type Notice = {
		id: string;
		kind: 'vote' | 'shift' | 'project' | 'mention';
		title: string;
		detail: string;
		href: string;
		action: string;
	};

	let {
		shifts,
		projects,
		canVote,
		readOnly = false
	}: {
		shifts: Shift[];
		projects: UpcomingProjectAssignment[];
		canVote: boolean;
		readOnly?: boolean;
	} = $props();

	let open = $state(false);
	let pendingVotes = $state<EligibleVote[]>([]);
	let mentions = $state<Notice[]>([]);
	let cleanup = $state<Notice[]>([]);
	let votesLoading = $state(false);
	let readsLoading = $state(true);
	let readKeys = $state<Set<string>>(new Set());
	let markingRead = $state('');
	let markingAllRead = $state(false);
	let readMessage = $state('');
	let notificationCenter: HTMLDivElement;

	const notices = $derived.by(() => {
		const items: Notice[] = [...mentions.filter((m) => !readKeys.has(m.id)), ...cleanup];
		for (const vote of pendingVotes) {
			items.push({
				id: `vote:${vote.id}`,
				kind: 'vote',
				title: vote.question,
				detail: vote.id.startsWith('community:')
					? vote.deadline
						? 'Object by ' +
							new Date(vote.deadline).toLocaleString('en-US', {
								dateStyle: 'medium',
								timeStyle: 'short'
							})
						: 'Community event · 48 hours to object after notification'
					: vote.deadline
						? `Respond by ${dateLabel(vote.deadline)}`
						: 'Your response is needed',
				href: votePath(vote.id),
				action: vote.id.startsWith('community:') ? 'Review event' : 'Vote now'
			});
		}
		for (const shift of shifts.slice(0, 3)) {
			items.push({
				id: `shift:${shift.id}`,
				kind: 'shift',
				title: shift.title,
				detail: `${dateLabel(shift.dateValue)}${shift.timeLabel ? ` · ${shift.timeLabel}` : ''}`,
				href: '#calendar',
				action: 'View shift'
			});
		}
		for (const assignment of projects.slice(0, 3)) {
			const role = assignment.roles.includes('Host') ? 'You’re hosting' : 'You’re attending';
			items.push({
				id: `${assignment.record.source}:${assignment.record.id}`,
				kind: 'project',
				title: assignment.record.title,
				detail: `${role} · ${dateLabel(assignment.record.dateValue)}`,
				href: `/items/${assignment.record.source}/${assignment.record.id}`,
				action: assignment.roles.includes('Host') ? 'Manage' : 'View'
			});
		}
		return [...items, ...mentions.filter((m) => readKeys.has(m.id))];
	});
	const unreadCount = $derived(notices.filter((notice) => !readKeys.has(notice.id)).length);

	function dateLabel(value: string): string {
		if (!value) return 'Date unavailable';
		const parsed = new Date(value.includes('T') ? value : `${value}T12:00:00Z`);
		return Number.isNaN(parsed.getTime())
			? value
			: new Intl.DateTimeFormat('en-US', {
					month: 'short',
					day: 'numeric',
					timeZone: 'UTC'
				}).format(parsed);
	}

	async function loadVotes() {
		if (!canVote) return;
		votesLoading = true;
		try {
			const response = await fetch('/api/votes');
			const result = (await response.json()) as { votes?: EligibleVote[] };
			if (response.ok) pendingVotes = (result.votes ?? []).filter((vote) => !vote.hasVoted);
		} finally {
			votesLoading = false;
		}
	}

	async function loadReadKeys() {
		try {
			const response = await fetch('/api/notifications/read');
			const result = (await response.json()) as {
				readKeys?: string[];
				cleanup?: Notice[];
				mentions?: Notice[];
			};
			if (response.ok) {
				readKeys = new Set(result.readKeys ?? []);
				cleanup = result.cleanup ?? [];
				mentions = result.mentions ?? [];
			}
		} finally {
			readsLoading = false;
		}
	}

	async function markRead(notice: Notice) {
		if (readOnly || readKeys.has(notice.id)) return;
		markingRead = notice.id;
		readMessage = '';
		try {
			const response = await fetch('/api/notifications/read', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ key: notice.id })
			});
			if (!response.ok) throw new Error('Could not mark this item as read.');
			readKeys = new Set([...readKeys, notice.id]);
		} catch (cause) {
			readMessage = cause instanceof Error ? cause.message : 'Could not mark this item as read.';
		} finally {
			markingRead = '';
		}
	}

	async function markAllRead() {
		const keys = notices.filter((notice) => !readKeys.has(notice.id)).map((notice) => notice.id);
		if (readOnly || markingAllRead || keys.length === 0) return;
		markingAllRead = true;
		readMessage = '';
		try {
			for (let start = 0; start < keys.length; start += 25) {
				const response = await fetch('/api/notifications/read', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ keys: keys.slice(start, start + 25) })
				});
				if (!response.ok) throw new Error('Could not mark all notifications as read.');
			}
			readKeys = new Set([...readKeys, ...keys]);
		} catch (cause) {
			readMessage =
				cause instanceof Error ? cause.message : 'Could not mark all notifications as read.';
		} finally {
			markingAllRead = false;
		}
	}

	function closeWhenOutside(event: PointerEvent) {
		if (open && event.target instanceof Node && !notificationCenter.contains(event.target)) {
			open = false;
		}
	}

	function followNotice() {
		open = false;
	}

	onMount(() => {
		void Promise.all([loadVotes(), loadReadKeys()]);
		window.addEventListener('motion-archived', loadVotes);
		const refresh = () => {
			if (!document.hidden) void loadReadKeys();
		};
		window.addEventListener('focus', refresh);
		const timer = window.setInterval(refresh, 120000);
		return () => {
			window.clearInterval(timer);
			window.removeEventListener('focus', refresh);
			window.removeEventListener('motion-archived', loadVotes);
		};
	});
</script>

<svelte:window
	onkeydown={(event) => event.key === 'Escape' && (open = false)}
	onpointerdown={closeWhenOutside}
/>

<div class="notification-center" bind:this={notificationCenter}>
	<button
		class="notification-trigger"
		type="button"
		aria-label={`Open notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
		aria-expanded={open}
		aria-controls="notification-panel"
		onclick={() => {
			open = !open;
			if (open) void Promise.all([loadVotes(), loadReadKeys()]);
		}}
	>
		<span aria-hidden="true">●</span>
		{#if unreadCount}<strong>{unreadCount > 9 ? '9+' : unreadCount}</strong>{/if}
	</button>

	{#if open}
		<div class="notification-panel" id="notification-panel">
			<div class="notification-heading">
				<div>
					<p class="eyebrow">Action center</p>
					<h2>Needs your attention</h2>
				</div>
				<div class="notification-heading-actions">
					<button
						type="button"
						class="text-button"
						onclick={markAllRead}
						disabled={readOnly || markingAllRead || unreadCount === 0}
					>
						{markingAllRead ? 'Saving…' : 'Mark all as read'}
					</button>
					<button type="button" class="text-button" onclick={() => (open = false)}>Close</button>
				</div>
			</div>
			{#if readMessage}<p class="notification-message" role="alert">{readMessage}</p>{/if}

			{#if (votesLoading || readsLoading) && notices.length === 0}
				<p class="notification-empty" role="status">Checking for updates…</p>
			{:else if notices.length}
				<div class="notification-list">
					{#each notices as notice (notice.id)}
						<article class:read={readKeys.has(notice.id)}>
							<span class={`notification-icon notice-${notice.kind}`} aria-hidden="true"></span>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
							<a href={notice.href} onclick={followNotice}>
								<strong>{notice.title}</strong>
								<small>{notice.detail}</small>
								<b>{notice.action}</b>
							</a>
							<button
								type="button"
								onclick={() => markRead(notice)}
								disabled={readOnly || markingRead === notice.id || readKeys.has(notice.id)}
							>
								{readKeys.has(notice.id)
									? 'Read'
									: markingRead === notice.id
										? 'Saving…'
										: 'Mark as read'}
							</button>
						</article>
					{/each}
				</div>
			{:else}
				<p class="notification-empty">You’re all caught up. Nothing needs your attention.</p>
			{/if}
		</div>
	{/if}
</div>
