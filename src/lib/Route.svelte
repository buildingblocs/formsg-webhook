<script lang="ts">
	/** A form's line to its destination: solid when saving works, broken when it does not. */
	let { state }: { state: 'on' | 'off' | 'failing' } = $props();
	const text = { on: 'saves to', off: 'switched off from', failing: 'is failing to save to' };
</script>

<span class="sr-only">{text[state]}</span>
<svg class="h-5 w-full min-w-10" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
	{#if state === 'failing'}
		<path d="M0 10H82M118 10H200" class="stroke-primary-500" />
		<path d="M90 3L98 17M102 3L110 17" class="stroke-danger-500" />
	{:else}
		<path d="M0 10H200" class="stroke-primary-500" stroke-dasharray={state === 'off' ? '3 9' : undefined} />
	{/if}
</svg>

<style>
	path {
		fill: none;
		stroke-width: 2.5;
		vector-effect: non-scaling-stroke;
	}
</style>
