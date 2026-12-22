# FormSG sync: design

Status: approved 2026-12-22 (Netlify + Turso)

## Why

BuildingBloCS runs FormSG forms and wants the submissions in Google Sheets or Notion. The previous version (`buildingblocs/formsg-gsheet-sync`) needs a config edit and redeploy per form, needs a long-running server, supports Sheets only, and cannot read FormSG's current webhook format. Our reading of the goal, not yet confirmed: organisers can connect a form without a developer.

## Decided with the user

- A web app on Netlify, with a Turso database, that receives FormSG webhooks and saves to Google Sheets or Notion.
- One team only. No separate organisations or workspaces.
- Sign-in with Microsoft.
- Form secret keys are kept in the app and can be retrieved later, so they are not lost.

## Goals

- Connect a form entirely from the browser.
- Never lose a submission silently; never create duplicate rows on a retry.
- Keep answers in the right column when a form is edited.

## Non-goals

- Copying attachment files (file names only). Importing past submissions. Writing one form to several destinations. Roles: every team member can do everything.

## Must not happen

- An unauthenticated or forged request reaches a sheet or database.
- Answers or secret keys appear in logs.
- Losing the app's master key makes the stored form keys unrecoverable.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **One SvelteKit app on Netlify with Turso, saving during the webhook request (picked)** | Fewest parts. FormSG waits 10 seconds, which is enough for the few API calls needed. Failures are stored and FormSG can retry. |
| Webhook hands work to a background function that saves it | Better for bursts, but more parts, and FormSG no longer sees failures, so its own retries stop helping. |
| No interface, configuration in files, as today | Smallest, but keeps the problem we are solving. |

### Hosting

| Option | Why / why not |
| --- | --- |
| **Netlify + Turso (picked by the user)** | Free, and runs the official SDK unchanged. Functions get 60 seconds and 1 GB. |
| Cloudflare Workers | Originally requested. The free plan allows 10 ms of CPU per request; the SDK measured about 25 ms warm and 130 ms cold locally. Needs the paid plan or custom crypto code. |
| Netlify's own database | Stays awake at least 5 minutes per use (about 0.8 credits), so around 360 spread-out submissions could use the month's 300 credits. |

**Known limit:** when the free credits run out, Netlify takes every site on the account offline until the next billing cycle, and FormSG only retries for about 24 hours. Production deploys cost 15 credits each, so test on a branch deploy. Prefer a Netlify account used only for this app.

## Using it

**Sign in.** Single-tenant Microsoft Entra app. The app checks the token's tenant and matches the person to the team list. After first sign-in they are tied to their Microsoft account ID, not their email. The first member is set in configuration; a Team page adds and removes others.

**Add a form.** Name, FormSG link (gives the form ID), secret key, and hosted or self-hosted FormSG. Choose a sheet tab, or a Notion database, that has been shared with the app; the app tests that it can write there. It then shows a long random webhook URL and reminds the user to turn on **Enable retries** in FormSG.

**Form page.** Recent deliveries with status and reason, Retry, on/off switch, and Reveal/Download secret key. Each reveal is recorded with who and when. Replacing a key keeps the old one. Removing a form archives it and keeps its keys.

## Receiving a submission

1. Find the form by the random part of the URL. Unknown: 404. Switched off or archived: refuse.
2. Verify the signature against the configured public address, never the request's Host header. Production or development signing key depends on the form's setting.
3. The signature does not cover the body, so require its submission ID and form ID to match the body, and the form ID to match the form.
4. Store the still-encrypted payload, keyed by (submission ID, workflow step). Legacy submissions are step 0. Already saved: return 200.
5. Take a short per-form lock in the database, so simultaneous submissions cannot both add columns.
6. Decrypt (version 4 with `cryptoV4`, 2.1 with `crypto`), turn answers into text, and save.
7. Saved: delete the payload and return 200. Failed: keep the payload, record a reason that contains no answers, and return an error so FormSG retries.

Workflow steps update one row. A late older step never overwrites a newer one. Before creating a row or page the app looks for the Response ID in the destination, because a write that timed out may have succeeded.

Payloads still unsaved after 30 days are deleted during later requests, so no scheduled job is needed.

**Known limit:** self-hosted FormSG uses development signing keys that are public. For those forms the secrecy of the URL is the only real protection. The app says so when that option is chosen, and can issue a new URL.

## Destinations

Both get Response ID, submission time, one column per question, and verified Singpass/Corppass and payment details when present. Everything is saved as text, so leading zeros survive. Tables, addresses and children become readable text in one cell. Drawn signatures are recorded as "Signed". Questions are tracked by FormSG field ID.

- **Google Sheets:** a service account that sheets are shared with. Columns carry hidden metadata, so renaming or moving them is safe. Values are written raw, so an answer cannot run as a formula.
- **Notion:** an internal connection that databases are shared with. API version pinned to `2026-12-01`. Columns are tracked by property ID. Text is split into 2,000-character pieces, up to Notion's 100-piece limit; longer answers are marked as cut. Rate-limit responses count as failures to retry.

## Secret keys

Form keys are encrypted (AES-GCM) in Turso with a master key held as a secret Netlify environment variable, never in the database. **The team must also keep the master key in a password manager**. Without it, the stored form keys cannot be recovered.

## The team supplies

- Microsoft Entra tenant and app registration (tenant ID, client ID, client secret).
- Google service account JSON with the Sheets API enabled.
- Notion internal connection token.
- Netlify account, Turso database URL and token, and the app's public address.

## Builder's calls

- Existing SvelteKit starter, switched to `@sveltejs/adapter-netlify` 7, using Node functions, not edge functions.
- One `staging` branch deploy with its own address, Turso database and master key. Pull request previews change address, so sign-in cannot work there.
- Plain `fetch` for Google and Notion, not their large client libraries.
- Vitest in Node against a local SQLite file through the Turso client, plus a smoke test of the built app.
- Tests cover both payload formats, forged and mismatched signatures, duplicates, out-of-order steps, simultaneous submissions, edited forms, and timed-out writes.
