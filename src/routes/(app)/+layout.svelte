<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';
	let { data, children }: LayoutProps = $props();
	const tab = '-mb-px flex items-center gap-2 border-b-2 border-transparent py-4 font-medium text-secondary-500 hover:text-primary-600';
	const active = 'border-primary-500! text-primary-500';
	const here = $derived(page.url.pathname);
</script>

<header class="border-b border-neutral-300 bg-white">
<div class="mx-auto flex max-w-5xl flex-wrap items-center gap-x-8 gap-y-2 px-5">
	<nav class="flex gap-6" aria-label="Main">
		<a class={[tab, here !== '/team' && active]} href="/">
			<Icon name="form" /> Forms
		</a>
		<a class={[tab, here === '/team' && active]} href="/team">
			<Icon name="team" /> Team
		</a>
	</nav>
	<form method="POST" action="/auth/logout" class="ml-auto flex flex-wrap items-center gap-x-4">
		<span class="text-secondary-500 max-sm:hidden">{data.member.email}</span>
		<button class="link">Sign out</button>
	</form>
</div>
</header>
<main class="mx-auto max-w-5xl px-5 pt-10 pb-20">
	{@render children()}
</main>
