<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import type { monthlySlots } from '$lib/server/shifts/monthly';
	type Slot = ReturnType<typeof monthlySlots>[number];
	let {
		readOnly = false,
		onChange,
		onMonth
	}: { readOnly?: boolean; onChange?: () => void; onMonth?: (month: string) => void } = $props();
	let months = $state<string[]>([]);
	let month = $state('');
	let slots = $state<Slot[]>([]);
	let selected = $state('');
	let loading = $state(true);
	let saving = $state(false);
	let failed = $state(false);
	let message = $state('');
	const available = $derived(slots.filter((s) => !s.covered));
	const mine = $derived(slots.filter((s) => s.mine));
	const choice = $derived(available.find((s) => s.id === selected));
	const monthLabel = new Intl.DateTimeFormat('en-US', {
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC'
	});
	const dayLabel = new Intl.DateTimeFormat('en-US', {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	});
	function label(s: Slot) {
		return dayLabel.format(new Date(s.date + 'T12:00:00Z')) + ' · ' + s.time;
	}
	let sequence = 0;
	export function followCalendar(target: string) {
		if (!saving && target !== month && months.includes(target)) void refresh(target);
	}
	export async function refresh(target = month) {
		const current = ++sequence;
		loading = true;
		selected = '';
		message = '';
		failed = false;
		try {
			const response = await fetch('/api/shifts?month=' + encodeURIComponent(target));
			const result = (await response.json()) as {
				months: string[];
				month: string;
				slots: Slot[];
				message?: string;
			};
			if (current !== sequence) return;
			if (!response.ok) throw new Error(result.message || 'Could not load shifts.');
			slots = result.slots;
			months = result.months;
			month = result.month;
		} catch (cause) {
			if (current !== sequence) return;
			failed = true;
			slots = [];
			message = cause instanceof Error ? cause.message : 'Could not load shifts.';
		} finally {
			if (current === sequence) loading = false;
		}
	}
	async function save(slot: Slot, release = false) {
		if (
			saving ||
			readOnly ||
			(release && !window.confirm('Release your shift on ' + label(slot) + '?'))
		)
			return;
		saving = true;
		try {
			const response = await fetch(release ? '/api/shifts/switch' : '/api/shifts/signup', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ shiftId: slot.id, release })
			});
			const result = (await response.json()) as { message?: string };
			if (!response.ok) {
				if (response.status === 409) await refresh();
				throw new Error(result.message || 'Could not update the shift.');
			}
			onChange?.();
			await refresh();
			if (!failed) message = (release ? 'Released ' : 'You’re covering ') + label(slot) + '.';
			await invalidateAll();
		} catch (cause) {
			failed = true;
			message = cause instanceof Error ? cause.message : 'Could not update the shift.';
		} finally {
			saving = false;
		}
	}
	onMount(() => {
		void refresh();
	});
</script>

<section class="shift-panel" id="shifts" aria-labelledby="shift-heading">
	<h2 id="shift-heading">Host CoLab open hours</h2>
	<p>
		Choose a day that works for you each month. Hosting is optional. Only confirmed shifts appear on
		the calendar.
	</p>
	<div class="picker">
		<label
			>Month
			<select
				disabled={loading || saving}
				value={month}
				onchange={(e) => {
					const target = e.currentTarget.value;
					onMonth?.(target);
					void refresh(target);
				}}
			>
				{#each months as key (key)}<option value={key}
						>{monthLabel.format(new Date(key + '-01T12:00:00Z'))}</option
					>{/each}
			</select>
		</label>
		<label
			>Available dates · Eastern time
			<select bind:value={selected} disabled={!available.length || saving || loading}>
				<option value=""
					>{loading
						? 'Checking dates…'
						: available.length
							? 'Choose a shift (' + available.length + ' open)'
							: failed
								? 'Dates unavailable'
								: 'No open dates this month'}</option
				>
				{#each available as slot (slot.id)}<option value={slot.id}
						>{label(slot)}{slot.title !== 'CoLab open hours' ? ' · ' + slot.title : ''}</option
					>{/each}
			</select>
		</label>
		<button
			disabled={!choice || saving || loading || readOnly}
			onclick={() => choice && save(choice)}>{saving ? 'Saving…' : 'Confirm sign-up'}</button
		>
	</div>
	{#if readOnly}<p>Sign-ups are disabled while viewing another member’s dashboard.</p>{/if}
	{#if message}<div class="shift-message" class:error={failed} role="status">
			{message}
			{#if failed}<button class="release" onclick={() => refresh()}>Refresh dates</button>{/if}
		</div>{/if}
	{#if mine.length && !loading}
		<div class="mine">
			<strong>Your shifts this month</strong>
			{#each mine as slot (slot.id)}<span
					>{label(slot)}
					{#if !readOnly && slot.canRelease}<button
							class="release"
							disabled={saving}
							onclick={() => save(slot, true)}
							aria-label={'Release ' + label(slot)}>Release</button
						>{/if}</span
				>{/each}
		</div>
	{/if}
</section>

<style>
	.shift-panel {
		padding: 1.25rem 1.5rem;
	}
	h2 {
		font-size: 1.35rem;
		max-width: none;
		line-height: 1.25;
		letter-spacing: -0.025em;
	}
	p {
		font-size: 0.94rem;
		line-height: 1.45;
		margin: 0.45rem 0 1rem;
	}
	.picker {
		display: grid;
		grid-template-columns: minmax(10rem, 1fr) minmax(0, 2fr) auto;
		gap: 0.85rem;
		align-items: end;
	}
	label {
		min-width: 0;
		display: grid;
		gap: 0.4rem;
		font-weight: 600;
		font-size: 0.86rem;
	}
	select,
	button {
		border: 0;
		border-radius: 0.6rem;
		padding: 0.65rem 0.8rem;
		min-height: 2.8rem;
		font: inherit;
		cursor: pointer;
	}
	select {
		width: 100%;
		min-width: 0;
		background: #fffdf8;
		color: #17251e;
		font-size: 1rem;
	}
	button {
		background: #edbd65;
		color: #17251e;
		font-weight: 700;
	}
	button:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.mine {
		margin-top: 1rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.65rem;
		font-size: 0.9rem;
	}
	.mine span {
		border-radius: 1rem;
		padding: 0.3rem 0.8rem;
		background: #ffffff16;
	}
	.release {
		background: transparent;
		color: #ffda90;
		text-decoration: underline;
		min-height: 2rem;
		padding: 0.25rem;
	}
	@media (max-width: 720px) {
		.picker {
			grid-template-columns: minmax(0, 1fr);
		}
		.shift-panel {
			padding: 1rem;
		}
	}
</style>
