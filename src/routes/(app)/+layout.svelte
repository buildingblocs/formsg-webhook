<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import type { LayoutProps } from './$types';
	let { data, children }: LayoutProps = $props();
</script>

<header class="border-b border-neutral-300 bg-white">
<div class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-8 gap-y-2 px-5">
	<a class="text-primary-500 flex items-center gap-2 py-4 font-semibold" href="/">
		<Icon name="form" /> FormSG sync
	</a>
	<form method="POST" action="/auth/logout" class="ml-auto flex flex-wrap items-center gap-x-4">
		<span class="text-secondary-500 max-sm:hidden">{data.member.email}</span>
		<button class="link">Sign out</button>
	</form>
</div>
</header>
<main class="mx-auto max-w-5xl px-5 pt-10 pb-20">
	{@render children()}
</main>
