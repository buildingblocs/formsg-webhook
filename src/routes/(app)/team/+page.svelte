<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import Notice from '#lib/Notice.svelte';
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Team</title></svelte:head>

<h1>Team</h1>
<p class="mt-3 max-w-prose">
	Everyone here can add forms, see their secret keys and change this list. They sign in with their
	Microsoft account from your organisation.
</p>

<form method="POST" action="?/add" use:enhance class="field mt-8 max-w-xl">
	<label for="email">Microsoft account email</label>
	<div class="flex gap-3 max-sm:flex-col">
		<input class="input" id="email" name="email" type="email" required autocomplete="off" />
		<button class="button shrink-0"><Icon name="addPerson" /> Add person</button>
	</div>
	{#if form?.message}<Notice kind="bad" role="alert">{form.message}</Notice>{/if}
</form>

<ul class="panel mt-8 max-w-3xl">
	{#each data.members as member (member.id)}
		<li class="border-neutral-300 flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-5 py-4 last:border-0">
			<span class="min-w-0">
				<strong class="break-words">{member.name ?? member.email}</strong>
				{#if member.name}<span class="text-secondary-500 block break-all">{member.email}</span>{/if}
			</span>
			{#if !member.joined}<span class="tag wait">Has not signed in yet</span>{/if}
			{#if member.id === data.member.id}
				<span class="text-secondary-500 ml-auto">You</span>
			{:else}
				<form method="POST" action="?/remove" use:enhance class="ml-auto">
					<button class="link icon-link" name="id" value={member.id} aria-label="Remove {member.email}"><Icon name="remove" /> Remove</button>
				</form>
			{/if}
		</li>
	{/each}
</ul>
