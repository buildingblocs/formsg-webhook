# FormSG sync

Receives FormSG webhooks and saves each submission to Google Sheets or Notion. Anyone in your Microsoft organisation can add forms in the browser.

- One row or page per submission. Retries do not create duplicates, and later workflow steps update the same row.
- Columns follow each question, so editing the form, or renaming and moving columns, is safe.
- Form secret keys are stored encrypted, and can be retrieved in the app.
- Attachments: only file names are saved.

## Set up

Do these once. Each gives you values for the settings in [`.env.example`](.env.example).

1. **Address.** Decide the app's public address, for example `https://formsg-sync.netlify.app`. This is `APP_URL`.
2. **Turso.** Create a database and a token for it.
3. **Microsoft.** In Entra, register an app for your organisation only (single tenant). Add a **Web** redirect URI: `<APP_URL>/auth/callback`. For local development, also add `http://localhost:5173/auth/callback`. Create a client secret and note when it expires, because sign-in stops working then.
4. **Google.** In Google Cloud, enable the **Google Sheets API**, create a service account, and download a JSON key. Use its `client_email` and `private_key`.
5. **Notion.** Create an internal connection that can read, insert and update content.
6. **Master key.** Run `openssl rand -base64 32`. **Save it in your password manager too.** If it is lost, the stored form keys cannot be recovered.
7. **Netlify.** Import this repository and add all the settings as environment variables, then deploy.

### Who can sign in

Everyone in your Microsoft organisation, including guest accounts. All of them can change every form and see its secret keys; the app records who reveals a key.

To limit it to some people, open the app under **Enterprise applications** in Entra, turn on **Assignment required** and assign them. Someone who leaves can no longer sign in, but a session they already started lasts up to 7 days.

### Netlify's free plan

If the monthly credits run out, Netlify takes **every site on the account** offline until the next billing cycle, and FormSG only retries for about 24 hours. Each production deploy uses 15 credits, so try changes on a test deploy first. A separate Netlify account for this app is safer.

### A test deploy

Use one branch, such as `staging`, with Netlify branch deploys turned on. Its address stays the same (`https://staging--<site>.netlify.app`). Previews for individual pull requests change address each time, so sign-in does not work on them.

In Netlify, give that branch its own `APP_URL`, `DATABASE_URL`, `DATABASE_TOKEN` and `MASTER_KEY`. Never reuse the production database. Add its `/auth/callback` address in Entra as well.

## Adding a form

1. Share the Google Sheet with the service account as an Editor, or add the connection to the Notion database.
2. Choose **Add form** and follow the page.
3. Paste the webhook link into FormSG under **Settings > Webhooks**, and turn on **Enable retries**.

Self-hosted FormSG signs webhooks with a key that is public, so anyone who knows a form's webhook link could send fake submissions. Keep the link private. You can replace it on the form's page.

## Development

```sh
pnpm install
cp .env.example .env   # then fill in at least MASTER_KEY and the MS_ values
pnpm dev
pnpm test
pnpm check
```

FormSG cannot reach `localhost`. To receive a real webhook, use the test deploy or a tunnel, and set `APP_URL` to that address.

`src/lib/server/deliver.ts` is the best place to start reading: it follows one submission from request to row. The design is in `docs/superpowers/specs`.
