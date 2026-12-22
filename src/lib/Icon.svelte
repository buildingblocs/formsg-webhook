<script lang="ts">
	import { icons, type IconName } from './icons.ts';
	/** Decorative: always sits beside text that says the same thing. */
	let { name, class: extra = 'size-5' }: { name: IconName; class?: string } = $props();
</script>

<svg class={['shrink-0', extra]} viewBox="0 0 24 24" aria-hidden="true">
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- fixed markup from icons.ts -->
	{@html icons[name]}
</svg>
