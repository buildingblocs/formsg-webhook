# FormSG Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax.

**Goal:** A Netlify-hosted web app where the team connects FormSG forms to Google Sheets or Notion.

**Architecture:** SvelteKit app. The webhook route verifies, stores the encrypted payload, then saves it during the request. Core modules take their dependencies as arguments; `server/app.ts` wires them from the environment.

**Tech Stack:** SvelteKit 3, Svelte 5, Tailwind 4, `@sveltejs/adapter-netlify` 7, `@libsql/client`, `@opengovsg/formsg-sdk` 8.6.1 (9.0.0 was one day old and held back by pnpm's release-age policy), Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-22-formsg-sync-design.md`

## Global Constraints

- Node 22, pnpm. Imports use `#lib/...` with file extensions.
- Notion-Version `2026-12-01`; text pieces of 2,000 characters, at most 100.
- FormSG waits 10 s. Each outside request times out after 8 s.
- Answers, keys and tokens never go in logs or stored error messages.
- Environment: `APP_URL, DATABASE_URL, DATABASE_TOKEN, MASTER_KEY, FIRST_MEMBER_EMAIL, MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY, NOTION_TOKEN`. (Google email and key separately: function environments are limited to about 4 KB.)
- Not a git repository: skip commit steps.

## Review Focus

1. Two questions with the same text: two separate columns. (Tasks 3, 4)
2. An answer beginning with `=`: stored as text. (Task 3)
3. An answer longer than the destination allows: cut and marked, not a failed delivery. (Tasks 3, 4)
4. Someone renames, moves or deletes a column: the next submission still lands correctly. (Tasks 3, 4)
5. A wrong secret key: a readable reason, and retry works once it is replaced. (Task 5)

## Tasks

### Task 1: Foundations
**Files:** `src/env.ts`, `src/lib/server/{db,vault,locks}.ts`, `scripts/migrate.mjs`, `netlify.toml`, `.env.example`, `vite.config.ts`; tests beside each module.
**Produces:** `createDb(url, token?): Client`, `migrate(db)`, `Vault(masterKeyB64).seal(text, context) / open(sealed, context)`, `withLock(db, name, fn, {waitMs, leaseMs})` throwing `BusyError`.
- [x] Tests: seal/open round trip; wrong context, wrong key and altered text throw; key must be 32 bytes; two `withLock` calls on one name never overlap; an expired lease can be taken; waiting too long throws `BusyError`.
- [x] Implement, run, pass.

### Task 2: Reading FormSG submissions
**Files:** `src/lib/server/{formsg,answers}.ts`.
**Produces:** `verifyWebhook({header, uri, body, formsgId, mode}): {submissionId, step}` throwing `RejectedError`; `readSubmission(body, secretKey, mode): Column[]` throwing `DecryptError`; `Column = {key, label, value}`.
- [x] Tests, both formats, using the SDK to sign and encrypt: valid; bad signature; expired; header/body submission ID mismatch; wrong form; wrong key; every field type to text; blanks kept as `''`; headings skipped; form order kept; verified and payment columns.
- [x] Implement, run, pass.

### Task 3: Google Sheets
**Files:** `src/lib/server/destinations/{types,http,google-auth,sheets}.ts`.
**Produces:** `Destination { inspect(link): Promise<{id, title, options: {id, name}[]}>; write(job: WriteJob): Promise<string | null> }`; `WriteJob = {formId, target: {id, optionId}, responseId, columns, ref, mayExist, lockColumns}`; `DestinationError` with a message safe to show.
- [x] Tests against an in-memory fake Sheets: first write makes headers; later write adds only new columns; moved/renamed/deleted column; duplicate labels; `=1+1` is a `stringValue`; long text cut at 50,000; `mayExist` updates the existing row; 403/404/429 give readable errors.
- [x] Implement, run, pass.

### Task 4: Notion
**Files:** `src/lib/server/destinations/notion.ts`; table `notion_columns`.
- [x] Tests against a fake Notion: Response ID goes in the title; same cases as Task 3, 2,000 × 100 text limit; a page found by Response ID is updated, not duplicated.
- [x] Implement, run, pass.

### Task 5: Forms and delivery
**Files:** `src/lib/server/{forms,deliver}.ts`, `src/routes/hook/[token]/+server.ts`.
**Produces:** `receive(app, token, header, rawBody): Promise<{status, message}>`, `retryDelivery(app, id)`, `purgeExpired(db)`; form create/list/get/toggle/archive/new URL/replace key/reveal key.
- [x] Tests: saved deletes payload; failure keeps it, returns 502; repeat returns 200 without a second write; older step after newer is skipped; simultaneous same submission writes once; off form refuses; wrong key then replaced key then retry succeeds; reveal is recorded; old keys kept; 30-day purge.
- [x] Implement, run, pass.

### Task 6: Microsoft sign-in and team
**Files:** `src/lib/server/{auth,members}.ts`, `src/hooks.server.ts`, `src/routes/{login,auth/callback,auth/start,auth/logout}`.
- [x] Tests: wrong tenant, audience, nonce or expiry refused; not on list refused; first member added only when list is empty; second sign-in matches Microsoft ID; removed member's session stops; cannot remove yourself.
- [x] Implement, run, pass.

### Task 7: Pages
**Files:** `src/routes/{+layout,+page,forms/new,forms/[id],team}`, README; remove starter examples.
- [x] Forms list, add form, form page, team page. Type check, build, then drive the built app in a browser with fake destinations.
