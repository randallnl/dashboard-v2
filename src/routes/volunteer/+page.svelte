<script lang="ts">
	import VolunteerOpportunities from '$lib/components/VolunteerOpportunities.svelte';
	import type { PageData } from './$types';
	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Volunteer opportunities · Queerlective</title></svelte:head>
<main id="main-content">
	<VolunteerOpportunities opportunities={data.opportunities} signedIn={Boolean(data.session)} />
</main>

<style>
	main {
		width: min(64rem, calc(100% - 2rem));
		margin: clamp(2rem, 6vw, 5rem) auto;
	}
</style>
