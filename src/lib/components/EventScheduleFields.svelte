<script lang="ts">
	let {
		project,
		schedule = $bindable()
	}: {
		project: boolean;
		schedule: { dateValue: string; endDateValue: string; startTime: string; endTime: string };
	} = $props();
</script>

<fieldset class="schedule-fields" aria-label="Eastern time schedule">
	<label>
		<span>{project ? 'Start date' : 'Event date'}</span>
		<input type="date" bind:value={schedule.dateValue} required={!project} />
	</label>
	<label>
		<span>{project ? 'Start time' : 'Event time'} (ET)</span>
		<input type="time" bind:value={schedule.startTime} disabled={!schedule.dateValue} />
	</label>
	{#if project}
		<label>
			<span>End date (optional)</span>
			<input type="date" min={schedule.dateValue} bind:value={schedule.endDateValue} />
		</label>
		<label>
			<span>End time (ET)</span>
			<input type="time" bind:value={schedule.endTime} disabled={!schedule.endDateValue} />
		</label>
	{/if}
</fieldset>
<small
	>Times are optional and use Eastern time.{#if project}
		Choose an end date to set an end time.{/if}</small
>

<style>
	.schedule-fields label,
	.schedule-fields input {
		min-width: 0;
		box-sizing: border-box;
	}
	.schedule-fields input:disabled {
		opacity: 0.55;
	}
	.schedule-fields {
		display: grid;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
		gap: 0.8rem;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	@media (max-width: 480px) {
		.schedule-fields {
			grid-template-columns: 1fr;
		}
	}
</style>
