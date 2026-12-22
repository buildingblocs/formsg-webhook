<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import Route from '#lib/Route.svelte';
	import { when } from '#lib/when.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const active = $derived(data.forms.filter((f) => !f.archived));
	const archived = $derived(data.forms.filter((f) => f.archived));
	const service = { sheets: 'Google Sheets', notion: 'Notion' };
</script>

<svelte:head><title>Forms</title></svelte:head>

<div class="flex flex-wrap items-center justify-between gap-4">
	<h1>Forms</h1>
	{#if active.length}<a class="button" href="/forms/new"><Icon name="plus" /> Add form</a>{/if}
</div>

{#if active.length === 0}
	<div class="panel mt-8 max-w-2xl px-7 py-8">
		<h2>Connect your first form</h2>
		<p class="mt-2 max-w-prose">
			You need the form’s FormSG link, its secret key, and a Google Sheet or Notion database to save to.
		</p>
		<a class="button mt-6" href="/forms/new"><Icon name="plus" /> Add form</a>
	</div>
{:else}
	<ul class="panel mt-8">
		{#each active as form (form.id)}
			<li class="border-neutral-300 border-b last:border-0">
				<a
					href="/forms/{form.id}"
					class="hover:bg-primary-100 grid items-center gap-x-5 gap-y-1 px-5 py-5 sm:grid-cols-[minmax(0,1fr)_minmax(3rem,9rem)_minmax(0,1fr)]"
				>
					<span class="text-lg font-medium break-words">{form.name}</span>
					<span class="max-sm:w-24">
						<Route state={!form.enabled ? 'off' : form.failed ? 'failing' : 'on'} />
					</span>
					<span class="break-words">
						{form.targetLabel}
						<span class="text-secondary-500 mt-0.5 flex items-center gap-1.5">
							<Icon name={form.destination} /> {service[form.destination]}
						</span>
					</span>
					<span class="text-secondary-500 sm:col-span-3">
						{#if form.failed}
							<span class="tag bad">
								{form.failed} not saved
							</span>
						{/if}
						{#if !form.enabled}<span class="tag wait">Switched off</span>{/if}
						{form.lastSaved ? `Last saved ${when(form.lastSaved)}` : 'Nothing saved yet'}
					</span>
				</a>
			</li>
		{/each}
	</ul>
{/if}

{#if archived.length}
	<details class="mt-10">
		<summary class="link icon-link"><Icon name="archive" /> Archived forms ({archived.length})</summary>
		<ul class="mt-3 grid gap-2">
			{#each archived as form (form.id)}
				<li><a class="link" href="/forms/{form.id}">{form.name}</a></li>
			{/each}
		</ul>
	</details>
{/if}
