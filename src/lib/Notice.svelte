<script lang="ts">
	import type { Snippet } from 'svelte';
	import Icon from './Icon.svelte';
	type Props = { kind?: 'info' | 'warn' | 'bad'; role?: 'alert' | 'status'; class?: string; children: Snippet };
	let { kind = 'info', role, class: extra, children }: Props = $props();
	const icon = { info: 'info', warn: 'warn', bad: 'error' } as const;
	const colour = { info: 'text-primary-500', warn: 'text-warning-800', bad: 'text-danger-500' };
</script>

<div class={['notice flex gap-2', kind, extra]} {role}>
	<Icon name={icon[kind]} class="size-6 {colour[kind]}" />
	<div class="min-w-0 grow">{@render children()}</div>
</div>
