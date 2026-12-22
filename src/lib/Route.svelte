<script lang="ts">
	/** A form's line to its destination: solid when saving works, broken when it does not. */
	let { state }: { state: 'on' | 'off' | 'failing' } = $props();
	const text = { on: 'saves to', off: 'switched off from', failing: 'is failing to save to' };
</script>

<span class="sr-only">{text[state]}</span>
<!-- The ends match the app's icon: a filled dot sends, a ring receives. -->
<span class={['flex w-full items-center', state === 'off' ? 'text-neutral-500' : 'text-primary-500']} aria-hidden="true">
	<span class="size-2.5 shrink-0 rounded-full bg-current"></span>
	{#if state === 'failing'}
		<svg class="h-5 min-w-1 flex-1 stroke-current" viewBox="0 0 200 20" preserveAspectRatio="none">
			<path d="M0 10H200" />
		</svg>
		<!-- A fixed size, so the break does not stretch with the line. -->
		<svg class="stroke-danger-500 h-5 w-6 shrink-0" viewBox="0 0 24 20">
			<path d="M5 3L13 17M12 3L20 17" />
		</svg>
		<svg class="h-5 min-w-1 flex-1 stroke-current" viewBox="0 0 200 20" preserveAspectRatio="none">
			<path d="M0 10H200" />
		</svg>
	{:else}
		<svg class="h-5 w-full min-w-6 stroke-current" viewBox="0 0 200 20" preserveAspectRatio="none">
			<path d="M0 10H200" stroke-dasharray={state === 'off' ? '3 7' : undefined} />
		</svg>
	{/if}
	<span class="size-2.5 shrink-0 rounded-full border-2 border-current"></span>
</span>

<style>
	path {
		fill: none;
		stroke-width: 2.5;
		vector-effect: non-scaling-stroke;
	}
</style>
