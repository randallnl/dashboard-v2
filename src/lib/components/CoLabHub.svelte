<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import InventoryPanel from './InventoryPanel.svelte';
	import RetailPanel from '$lib/components/RetailPanel.svelte';
	import CalendarPanel from '$lib/components/CalendarPanel.svelte';
	import CoLabUpcomingEventsRail from '$lib/components/CoLabUpcomingEventsRail.svelte';
	import ContentState from '$lib/components/ContentState.svelte';
	import DocumentLibrary from '$lib/components/DocumentLibrary.svelte';
	import ShiftPanel from '$lib/components/ShiftPanel.svelte';
	import VotePanel from '$lib/components/VotePanel.svelte';
	import WorkTradePanel from '$lib/components/WorkTradePanel.svelte';
	import type { MemberCapabilities, ProjectEventRecord } from '$lib/types/domain';

	let calendar = $state<CalendarPanel>();
	let picker = $state<ShiftPanel>();

	type CoLabSubpage = 'schedule' | 'resources' | 'documents' | 'retail' | 'inventory' | 'activity';

	let {
		capabilities,
		viewerCapabilities,
		isViewingAs,
		lockboxCode,
		websiteUrl,
		creativeGroundUrl,
		coLabActivity,
		upcomingCoLabEvents
	}: {
		capabilities: MemberCapabilities;
		viewerCapabilities: MemberCapabilities;
		isViewingAs: boolean;
		lockboxCode: string;
		websiteUrl: string;
		creativeGroundUrl: string;
		coLabActivity: import('$lib/types/domain').CoLabActivity[];
		upcomingCoLabEvents: ProjectEventRecord[];
	} = $props();

	const activeSubpage = $derived.by<CoLabSubpage>(() => {
		const requestedTab = page.url.searchParams.get('tab');
		if (requestedTab === 'activity') return 'activity';
		if (requestedTab === 'inventory') return 'inventory';
		if (requestedTab === 'retail') return 'retail';
		if (requestedTab === 'resources') return 'resources';
		if (requestedTab === 'documents') return 'documents';

		const legacyView = page.url.searchParams.get('view');
		if (legacyView === 'documents') return 'documents';
		if (['resources', 'votes', 'work-trade'].includes(legacyView ?? '')) {
			return 'resources';
		}

		return 'schedule';
	});
</script>

<section class="colab-hub" id="colab" aria-labelledby="colab-title">
	<header class="workspace-page-heading">
		<div>
			<p class="eyebrow">Shared member workspace</p>
			<h1 id="colab-title">CoLab</h1>
		</div>
		<!-- eslint-disable svelte/no-navigation-without-resolve -->
		<nav class="colab-subnav" aria-label="CoLab sections">
			<a class:active={activeSubpage === 'inventory'} href={`${resolve('/')}?view=colab&tab=inventory`}>Inventory</a>
			<a class:active={activeSubpage === 'retail'} href={`${resolve('/')}?view=colab&tab=retail`}
				>Retail</a
			>
			<a
				class:active={activeSubpage === 'schedule'}
				href={`${resolve('/')}?view=colab&tab=schedule`}>Schedule &amp; sign-ups</a
			>
			<a
				class:active={activeSubpage === 'resources'}
				href={`${resolve('/')}?view=colab&tab=resources`}>Resources &amp; tools</a
			>
			<a
				class:active={activeSubpage === 'documents'}
				href={`${resolve('/')}?view=colab&tab=documents`}>Documents</a
			>
			<a class:active={activeSubpage === 'activity'} href={`${resolve('/')}?view=colab&tab=activity`}>Recent activity</a>
			<a href={resolve('/kiosk')} target="_blank" rel="noopener" data-sveltekit-preload-data="off">Kiosk ↗</a>
		</nav>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</header>

	{#if activeSubpage === 'schedule'}
		<div class="colab-schedule-layout">
			{#if capabilities.canViewCalendar}
				<CoLabUpcomingEventsRail events={upcomingCoLabEvents} />
			{/if}
			<div class="colab-hub-content colab-schedule-content">
				{#if capabilities.canViewShifts}
					<ShiftPanel
						bind:this={picker}
						readOnly={isViewingAs}
						onChange={() => calendar?.load()}
						onMonth={(month) => calendar?.selectMonth(month)}
					/>
				{/if}
				{#if capabilities.canViewCalendar}
					<CalendarPanel bind:this={calendar}
						isAdmin={viewerCapabilities.isAdmin && !isViewingAs}
						readOnly={isViewingAs}
						onReassign={() => picker?.refresh()}
						onMonth={(month) => picker?.followCalendar(month)}
					/>
				{/if}
				{#if !capabilities.canViewCalendar && !capabilities.canViewShifts}
					<ContentState
						kind="empty"
						title="Schedule access is not available"
						message="Your membership does not currently include the CoLab schedule or studio shift sign-ups."
					/>
				{/if}
			</div>
		</div>
	{:else if activeSubpage === 'activity'}
		<section class="admin-activity-feed" aria-labelledby="colab-activity-title">
			<h2 id="colab-activity-title">CoLab recent activity</h2>
			{#if coLabActivity.length}<ol>
				{#each coLabActivity as entry (entry.id)}
					<li><span class="admin-activity-kind">{entry.kind}</span><div>
						{#if entry.vendor}<strong>{entry.vendor}</strong>{/if}
						<p>{entry.summary}</p><small>By {entry.actor} · </small><time datetime={entry.created_at}>{new Date(entry.created_at).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'})}</time>
					</div></li>
				{/each}
			</ol>{:else}<p>No CoLab activity yet.</p>{/if}
		</section>
	{:else if activeSubpage === 'inventory'}
		{#key viewerCapabilities.isAdmin && !isViewingAs}
			<InventoryPanel admin={viewerCapabilities.isAdmin && !isViewingAs} />
		{/key}
	{:else if activeSubpage === 'retail'}
		{#key [capabilities.canProcessRetail, viewerCapabilities.isAdmin, isViewingAs].join('-')}
			<RetailPanel
				canProcess={capabilities.canProcessRetail}
				canManage={viewerCapabilities.isAdmin && !isViewingAs}
				readOnly={isViewingAs}
			/>
		{/key}
	{:else if activeSubpage === 'resources'}
		<div class="colab-hub-content colab-resources-content">
			<article class="resources-card dashboard-top-resources" id="resources">
				<p class="eyebrow">Quick links</p>
				<h2>Resources</h2>
				<div class="resource-links">
					{#if lockboxCode}
						<div class="resource-detail">
							<span>Studio lock-box code</span>
							<code>{lockboxCode}</code>
						</div>
					{/if}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href="https://portal.queerlective.com/login" target="_blank" rel="noreferrer">
						<span>Manage CoLab member retail</span><span aria-hidden="true">↗</span>
					</a>
					{#if capabilities.canSubmitCommunityEvents}
						<a href="https://wkf.ms/4aSHDGu" target="_blank" rel="noreferrer">
							<span>Submit a community-led event</span><span aria-hidden="true">↗</span>
						</a>
					{/if}
					<a href="https://wkf.ms/4sNxnqk" target="_blank" rel="noreferrer">
						<span>Request materials or equipment</span><span aria-hidden="true">↗</span>
					</a>
					<a href="mailto:Randall@queerlective.com">
						<span>Contact CoLab support</span><span aria-hidden="true">→</span>
					</a>
					{#if websiteUrl}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href={websiteUrl} target="_blank" rel="noreferrer">
							<span>Your website</span><span aria-hidden="true">↗</span>
						</a>
					{/if}
					{#if creativeGroundUrl}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href={creativeGroundUrl} target="_blank" rel="noreferrer">
							<span>Your CreativeGround profile</span><span aria-hidden="true">↗</span>
						</a>
					{/if}
				</div>
			</article>

			{#if capabilities.canVote}
				<VotePanel isAdmin={viewerCapabilities.isAdmin && !isViewingAs} readOnly={isViewingAs} />
			{/if}
			<WorkTradePanel isAdmin={viewerCapabilities.isAdmin && !isViewingAs} readOnly={isViewingAs} />
		</div>
	{:else}
		<div class="colab-hub-content colab-documents-content">
			<DocumentLibrary />
		</div>
	{/if}
</section>
