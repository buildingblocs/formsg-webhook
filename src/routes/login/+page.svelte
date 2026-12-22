<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import Notice from '#lib/Notice.svelte';
	import Illustration from './Illustration.svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
</script>

<svelte:head><title>Sign in to FormSG sync</title></svelte:head>

<div class="grid min-h-dvh bg-white md:max-lg:grid-rows-[20.5rem_1fr] lg:grid-cols-[5fr_7fr]">
	<div class="bg-primary-500 hidden items-center justify-center p-8 md:flex lg:p-12">
		<div class="w-full max-w-72 lg:max-w-md"><Illustration /></div>
	</div>
	<div class="flex flex-col px-6 py-10 sm:px-12 lg:px-24">
		<main class="my-auto w-full max-w-xl py-10">
			<p class="text-primary-500 font-semibold">FormSG sync</p>
			<h1 class="text-secondary-500 mt-4 lg:text-[2.5rem] lg:leading-12 lg:tracking-[-0.022em]">
				Send form submissions straight to Google Sheets or Notion
			</h1>
			{#if data.problem === 'team'}
				<Notice kind="bad" role="alert" class="mt-8">
					That account is not on the team list. Ask someone on the team to add your email, then sign in
					again.
				</Notice>
			{:else if data.problem}
				<Notice kind="bad" role="alert" class="mt-8">
					Microsoft sign-in did not finish. Try again, using your organisation account.
				</Notice>
			{/if}
			<a
				class="button mt-10 w-full sm:w-auto"
				href="/auth/start"
				data-sveltekit-reload
				data-sveltekit-preload-data="off"
			>
				<Icon name="microsoft" /> Sign in with Microsoft
			</a>
			<p class="text-secondary-500 mt-4 text-sm">Only people on your team’s list can sign in.</p>
		</main>
		<footer class="text-secondary-500 text-sm">
			An independent tool, not run by FormSG or Open Government Products.
		</footer>
	</div>
</div>
