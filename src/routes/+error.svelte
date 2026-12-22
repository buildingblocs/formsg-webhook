<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>Something went wrong</title></svelte:head>

<main class="mx-auto max-w-xl px-5 py-20">
	<h1>
		{page.status === 404 ? 'This page does not exist' : 'The app could not load this page'}
	</h1>
	<p class="mt-3">
		{page.status === 404
			? 'The form may have a different link.'
			: 'Reload to try again. If it keeps happening, check the app’s settings and function logs on Netlify.'}
	</p>
	<a class="button mt-6" href="/">Go to forms</a>
</main>
