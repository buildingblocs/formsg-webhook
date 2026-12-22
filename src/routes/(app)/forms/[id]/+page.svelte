<script lang="ts">
	import Icon from '#lib/Icon.svelte';
	import Notice from '#lib/Notice.svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import Route from '#lib/Route.svelte';
	import { when } from '#lib/when.ts';
	import type { PageProps } from './$types';
	let { data, form: result }: PageProps = $props();
	const form = $derived(data.form);
	const failed = $derived(data.deliveries.filter((d) => d.status === 'failed'));
	const service = { sheets: 'Google Sheets', notion: 'Notion' };
	const status = {
		saved: 'Saved',
		failed: 'Not saved',
		pending: 'Saving',
		skipped: 'Replaced by a later step',
		expired: 'Deleted after 30 days'
	};
	let copied = $state(false);
	let busy = $state(false);
	let refreshing = $state(false);
	// Until something arrives, connecting FormSG is the job. After that, the submissions are.
	const setup = $derived(data.deliveries.length === 0);
	const route = $derived(!form.enabled || form.archived ? 'off' : failed.length ? 'failing' : 'on');

	async function refresh() {
		// Offline, reloading would replace the page with an error.
		if (busy || refreshing || !navigator.onLine) return;
		refreshing = true;
		try {
			await refreshAll();
		} finally {
			refreshing = false;
		}
	}

	async function copy() {
		await navigator.clipboard.writeText(data.hookUrl);
		copied = true;
		setTimeout(() => (copied = false), 2500);
	}
	function download(key: string) {
		const url = URL.createObjectURL(new Blob([key], { type: 'text/plain' }));
		const a = Object.assign(document.createElement('a'), {
			href: url,
			download: `Form Secret Key - ${form.name}.txt`
		});
		a.click();
		URL.revokeObjectURL(url);
	}
	const working: SubmitFunction = () => {
		busy = true;
		// Refresh even on failure: some may have been saved, and reasons change.
		return async ({ update }) => {
			await update({ refreshAll: true });
			busy = false;
		};
	};
</script>

<svelte:head><title>{form.name}</title></svelte:head>
<svelte:document onvisibilitychange={() => document.visibilityState === 'visible' && refresh()} />

{#snippet steps()}
	<li>In FormSG, open <strong>Settings</strong>, then <strong>Webhooks</strong>.</li>
	<li>
		Paste this link and turn on <strong>Enable retries</strong>, so FormSG sends a submission again if it could
		not be saved.
	</li>
	<li>Submit the form once to test it.</li>
{/snippet}

{#snippet webhook()}
	<section class="panel mt-10 px-5 py-6 sm:px-6">
		<h2>{data.isNew && setup ? 'Finish in FormSG' : 'Webhook link'}</h2>
		<div class="mt-4 flex gap-3 max-sm:flex-col">
			<input class="input" readonly value={data.hookUrl} aria-label="Webhook link" onfocus={(e) => e.currentTarget.select()} />
			<button class={['button shrink-0', !setup && 'plain']} onclick={copy}><Icon name={copied ? 'check' : 'copy'} /> {copied ? 'Copied' : 'Copy link'}</button>
		</div>
		{#if setup}
			<ol class="mt-4 grid max-w-prose list-decimal gap-1 pl-5">
				{@render steps()}
			</ol>
		{:else}
			<details class="mt-4">
				<summary class="link icon-link"><Icon name="help" /> How to connect it in FormSG</summary>
				<ol class="mt-2 grid max-w-prose list-decimal gap-1 pl-5">
					{@render steps()}
				</ol>
			</details>
		{/if}
		{#if form.mode === 'development'}
			<Notice kind="warn" class="mt-4 max-w-prose">
				Keep this link private. Your FormSG signs submissions with a public key, so anyone with the link could
				send fake ones.
			</Notice>
		{/if}
		{#if result?.renewed}
			<Notice class="mt-4" role="status">The old link no longer works. Paste the new one into FormSG.</Notice>
		{/if}
		<details class="mt-4">
			<summary class="link icon-link"><Icon name="link" /> Make a new link</summary>
			<form method="POST" action="?/renew" use:enhance class="mt-3">
				<p>The current link stops working straight away. Submissions fail until you update FormSG.</p>
				<button class="button plain mt-3">Replace the link</button>
			</form>
		</details>
	</section>
{/snippet}

<h1 class="break-words">{form.name}</h1>
<div class="panel mt-5 grid grid-cols-[auto_minmax(3rem,1fr)_minmax(0,auto)] items-center gap-4 px-5 py-4 sm:px-6">
	<span class="font-medium">FormSG</span>
	<Route state={route} />
	<span class="min-w-0 break-words">
		<span class="block font-medium">{form.targetLabel}</span>
		<span class="text-secondary-500 flex items-center gap-1.5 text-sm">
			<Icon name={form.destination} class="size-4" /> {service[form.destination]}
		</span>
	</span>
</div>

{#if form.archived}
	<Notice class="mt-6">
		<p>This form is archived. It refuses new submissions, and its secret keys are kept.</p>
		<form method="POST" action="?/archive" use:enhance>
			<button class="link icon-link" name="archived" value="false"><Icon name="restore" /> Restore form</button>
		</form>
	</Notice>
{/if}

{#if setup}{@render webhook()}{/if}

<section class="mt-10">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div class="flex items-center gap-4">
			<h2>Submissions</h2>
			<button type="button" class="link icon-link" onclick={refresh} disabled={busy || refreshing}>
				<Icon name="retry" /> {refreshing ? 'Refreshing…' : 'Refresh'}
			</button>
		</div>
		{#if failed.length > 1}
			<form method="POST" action="?/retryAll" use:enhance={working}>
				<button class="button" disabled={busy}><Icon name="retry" /> {busy ? 'Retrying…' : `Retry all ${failed.length}`}</button>
			</form>
		{/if}
	</div>
	{#if result?.retryProblem}<Notice kind="bad" class="mt-4" role="alert">{result.retryProblem}</Notice>{/if}
	{#if data.deliveries.length === 0}
		<p class="mt-3">None yet. Submit the form once to check that it arrives.</p>
		<details class="mt-3 max-w-prose">
			<summary class="link icon-link"><Icon name="help" /> Submitted, but nothing here?</summary>
			<p class="mt-2">The app refuses submissions it cannot verify. Check that:</p>
			<ul class="mt-1 list-disc pl-5">
				<li>the webhook link in FormSG is exactly the one above</li>
				<li>you added this form with its own FormSG link</li>
				<li>
					it really is on {form.mode === 'development' ? 'your own FormSG, not form.gov.sg' : 'form.gov.sg, not your own FormSG'}
				</li>
			</ul>
			<p class="mt-2">
				If the FormSG link or hosting is wrong, archive this form and add it again. The reason for each
				refusal is in the function logs on Netlify.
			</p>
		</details>
	{:else}
		<ul class="panel mt-4">
			{#each data.deliveries as d (d.id)}
				<li class="border-neutral-300 grid items-start gap-x-5 gap-y-1.5 border-b px-5 py-3.5 last:border-0 lg:grid-cols-[11.5rem_12rem_minmax(0,1fr)_5rem]">
					<span class="tabular-nums">{when(d.createdAt)}</span>
					<span>
						<span class={['tag', d.status === 'saved' && 'good', d.status === 'failed' && 'bad', d.status === 'pending' && 'wait']}>
							{status[d.status]}
						</span>
					</span>
					<span class="min-w-0">
						{#if d.reason && d.status === 'failed'}<span class="mb-1 block">{d.reason}</span>{/if}
						<span class="text-secondary-500 block text-sm leading-6 break-all">
							{d.submissionId}{d.step > 0 ? `, step ${d.step + 1}` : ''}
						</span>
					</span>
					{#if d.status === 'failed' || d.status === 'pending'}
						<form method="POST" action="?/retry" use:enhance={working} class="lg:justify-self-end">
							<button class="link icon-link" name="delivery" value={d.id} disabled={busy}><Icon name="retry" /> Retry</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		<p class="text-secondary-500 mt-3">
			Shows the latest 50, with unsaved ones first. Unsaved submissions stay encrypted here for 30 days.
		</p>
	{/if}
</section>

{#if !setup}{@render webhook()}{/if}

<section class="mt-10">
	<h2>Secret key</h2>
	{#if result?.keyProblem}<Notice kind="bad" class="mt-4" role="alert">{result.keyProblem}</Notice>{/if}
	{#if result?.replaced}
		<Notice class="mt-4" role="status">Key replaced. Retry any submissions the old key could not open.</Notice>
	{/if}
	<ul class="panel mt-4">
		{#each data.keys as key (key.id)}
			<li class="border-neutral-300 flex flex-wrap items-center gap-x-5 gap-y-2 border-b px-5 py-3.5 last:border-0">
				<span class="tag">{key.current ? 'In use' : 'Old'}</span>
				<span class="text-secondary-500">Added by {key.addedBy}, {when(key.createdAt)}</span>
				{#if result?.revealed?.id === key.id}
					{const secret = $derived(result.revealed.key)}
					<input class="input" readonly value={secret} aria-label="Secret key" onfocus={(e) => e.currentTarget.select()} />
					<button class="link icon-link" onclick={() => download(secret)}><Icon name="download" /> Download as a file</button>
				{:else}
					<form method="POST" action="?/reveal" use:enhance class="sm:ml-auto">
						<button class="link icon-link" name="key" value={key.id}><Icon name="show" /> Reveal key</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
	<div class="mt-4 grid gap-3">
		<details>
			<summary class="link icon-link"><Icon name="edit" /> Replace key</summary>
			<form method="POST" action="?/replaceKey" use:enhance class="mt-3 flex max-w-2xl gap-3 max-sm:flex-col">
				<input class="input" name="secretKey" type="password" required autocomplete="off" aria-label="New secret key" />
				<button class="button plain shrink-0">Replace key</button>
			</form>
		</details>
		{#if data.reveals.length}
			<details>
				<summary class="link icon-link"><Icon name="history" /> Who has seen the keys</summary>
				<ul class="mt-2">
					{#each data.reveals as reveal, i (i)}<li>{reveal.by}, {when(reveal.at)}</li>{/each}
				</ul>
			</details>
		{/if}
	</div>
</section>

{#if !form.archived}
	<section class="border-neutral-300 mt-12 flex flex-wrap items-start gap-x-10 gap-y-6 border-t pt-6">
		<form method="POST" action="?/toggle" use:enhance>
			<button class="button plain" name="enabled" value={String(!form.enabled)}>
				<Icon name="power" /> {form.enabled ? 'Switch off' : 'Switch on'}
			</button>
			<p class="text-secondary-500 mt-2 max-w-xs">
				{form.enabled ? 'Refuses new submissions until you switch it back on.' : 'Starts saving new submissions again.'}
			</p>
		</form>
		<form method="POST" action="?/archive" use:enhance>
			<button class="button plain" name="archived" value="true"><Icon name="archive" /> Archive form</button>
			<p class="text-secondary-500 mt-2 max-w-xs">Hides it and refuses new submissions. Keys and saved rows stay.</p>
		</form>
	</section>
{/if}
