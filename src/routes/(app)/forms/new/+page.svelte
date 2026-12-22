<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import Notice from '#lib/Notice.svelte';
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();

	type Found = { id: string; title: string; options: { id: string; name: string }[] };
	let mode = $state('production');
	let destination = $state<'sheets' | 'notion'>('sheets');
	let link = $state('');
	let secretKey = $state('');
	let found = $state<Found | null>(null);
	let optionId = $state('');
	let problem = $state('');
	let checking = $state(false);
	let saving = $state(false);

	const label = $derived.by(() => {
		const option = found?.options.find((o) => o.id === optionId);
		if (!found || !option) return '';
		return option.name === found.title ? found.title : `${found.title} / ${option.name}`;
	});

	function reset() {
		found = null;
		optionId = '';
		problem = '';
	}

	async function check() {
		reset();
		checking = true;
		const asked = `${destination} ${link}`;
		try {
			const response = await fetch('/api/inspect', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ destination, link })
			});
			const result = await response.json();
			if (asked !== `${destination} ${link}`) return; // Changed while we were asking.
			if (response.ok) {
				found = result;
				optionId = result.options[0]?.id ?? '';
			} else problem = result.message;
		} catch {
			problem = 'The app could not be reached. Check your connection and try again.';
		} finally {
			checking = false;
		}
	}
</script>

<svelte:head><title>Add form</title></svelte:head>

<h1>Add form</h1>

<form
	method="POST"
	class="panel divide-neutral-300 mt-8 grid max-w-4xl divide-y px-5 sm:px-8"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
		};
	}}
>
	<div class="section">
		<h2>The form</h2>
		<div class="grid gap-6">
			<div class="field">
				<label for="name">Name</label>
				<input class="input" id="name" name="name" required autocomplete="off" />
				<span class="hint">Shown in this app only.</span>
		</div>
		<fieldset class="field">
			<legend class="label mb-2">Where is it hosted?</legend>
			<label class="flex cursor-pointer items-center gap-3">
				<input type="radio" name="mode" value="production" bind:group={mode} /> form.gov.sg
			</label>
			<label class="flex cursor-pointer items-center gap-3">
				<input type="radio" name="mode" value="development" bind:group={mode} /> Our own FormSG
			</label>
			{#if mode === 'development'}
				<Notice kind="warn" class="mt-2">
					Self-hosted FormSG signs submissions with a key that is public. Keep this form’s webhook link
					private: anyone who has it could send fake submissions.
				</Notice>
			{/if}
		</fieldset>
		<div class="field">
			<label for="formLink">FormSG link</label>
			<input class="input" id="formLink" name="formLink" required autocomplete="off" placeholder={mode === 'production' ? 'https://form.gov.sg/…' : 'https://your-formsg-address/…'} />
		</div>
		<div class="field">
			<label for="secretKey">Secret key</label>
			<input class="input" id="secretKey" name="secretKey" type="password" required autocomplete="off" bind:value={secretKey} />
			<span class="hint">
				Paste it, or
				<label class="link has-focus-visible:outline-primary-500 has-focus-visible:outline-2">
					choose the key file<input
						type="file"
						accept=".txt,text/plain"
						class="sr-only"
						onchange={async (e) => (secretKey = (await e.currentTarget.files?.[0]?.text())?.trim() ?? secretKey)}
					/></label
				>. It is stored encrypted, and anyone who signs in can get it back later.
			</span>
		</div>
		</div>
	</div>

	<div class="section">
		<h2>Where to save</h2>
		<div class="grid gap-6">
			<fieldset class="flex flex-wrap gap-x-6 gap-y-2">
				<legend class="sr-only">Service</legend>
				<label class="flex cursor-pointer items-center gap-3">
					<input type="radio" name="destination" value="sheets" bind:group={destination} onchange={reset} /> <Icon name="sheets" class="size-6 -mr-1 text-secondary-500" /> Google Sheets
				</label>
				<label class="flex cursor-pointer items-center gap-3">
					<input type="radio" name="destination" value="notion" bind:group={destination} onchange={reset} /> <Icon name="notion" class="size-6 -mr-1 text-secondary-500" /> Notion
				</label>
			</fieldset>
			<p>
				{#if destination === 'sheets'}
					{#if data.googleEmail}
						Share the sheet with <strong class="break-all">{data.googleEmail}</strong> as an Editor first.
					{:else}
						Google Sheets is not set up for this app yet.
					{/if}
				{:else}
					In Notion, open the database, choose ••• then Connections, and add this app first.
				{/if}
			</p>
			<div class="field">
				<label for="link">{destination === 'sheets' ? 'Google Sheet link' : 'Notion database link'}</label>
				<div class="flex gap-3 max-sm:flex-col">
					<input
						class="input"
						id="link"
						autocomplete="off"
						bind:value={link}
						oninput={reset}
						onkeydown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								check();
							}
						}}
					/>
					<button type="button" class="button plain shrink-0" onclick={check} disabled={checking || !link}>
						<Icon name="search" /> {checking ? 'Checking…' : 'Check link'}
					</button>
				</div>
				{#if problem}<Notice kind="bad" role="alert">{problem}</Notice>{/if}
		</div>
		{#if found}
			<div class="field">
				<label for="optionId">{destination === 'sheets' ? `Tab in “${found.title}”` : 'Database'}</label>
				<select class="input" id="optionId" name="optionId" bind:value={optionId}>
					{#each found.options as option (option.id)}
						<option value={option.id}>{option.name}</option>
					{/each}
				</select>
				<span class="hint">Columns are added after anything already there.</span>
			</div>
			<input type="hidden" name="targetId" value={found.id} />
			<input type="hidden" name="targetLabel" value={label} />
		{/if}
		</div>
	</div>

	<div class="section">
		<div class="grid gap-4 md:col-start-2">
			{#if form?.message}<Notice kind="bad" role="alert">{form.message}</Notice>{/if}
			<div class="flex flex-wrap items-center gap-5">
				<button class="button" disabled={saving || !optionId}><Icon name="plus" /> {saving ? 'Adding…' : 'Add form'}</button>
				<a class="link" href="/">Cancel</a>
				{#if !optionId}<span class="text-secondary-500">Check the link to continue.</span>{/if}
			</div>
		</div>
	</div>
</form>

<style>
	.section {
		display: grid;
		align-content: start;
		gap: 1.5rem;
		padding-block: 2rem;
	}
	@media (min-width: 48rem) {
		.section {
			grid-template-columns: 12rem minmax(0, 1fr);
			gap: 2rem;
		}
	}
</style>
