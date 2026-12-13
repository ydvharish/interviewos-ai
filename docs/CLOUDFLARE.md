# Cloudflare deployment

This deployment uses Workers Static Assets for the web app and D1 for username accounts, interview history and self-review reports. The public Worker uses its own D1 database. Accounts and reports are separate from PythonAnywhere. [Open the workspace](https://interviewos-ai.hari241454.workers.dev/) The built-in question bank works with no provider key. Resume parsing runs on the device. Speech and vision models load from the project's published GitHub Pages assets through the same origin.

## Test locally

Use Node.js 24 and Wrangler 4.173.1, the version used in CI. From the repository root run:

```sh
npx wrangler@4.173.1 d1 execute DB --local --file scripts/cloudflare-schema.sql
npx wrangler@4.173.1 dev --local --port 8787
```

In another terminal run `node scripts/test_cloudflare_stage.mjs`. The test checks separate accounts, an interrupted interview, answer retries and persistence after signing back in.

## Deploy from GitHub

Cloudflare Workers Builds deploys the `feature/interviewos-ai-platform` branch to the `interviewos-ai` Worker using the bound D1 database. A push whose commit message starts with `[verify-public]` also runs the public browser test, which creates and removes its own test account.

## Set up in another account

Sign in to an account on the Workers Free plan with Wrangler OAuth. Create a D1 database named `interviewos-ai-stage` and place its returned database ID in the corresponding binding in `wrangler.jsonc`. From the feature branch run:

```sh
npx wrangler@4.173.1 login
npx wrangler@4.173.1 d1 create interviewos-ai-stage
# Set database_id on the DB binding before continuing.
npx wrangler@4.173.1 d1 execute DB --remote --file scripts/cloudflare-schema.sql
npx wrangler@4.173.1 deploy
```

Check the deployed `/api/health` endpoint, register a test user, complete an interview and reopen its report after signing in again. Confirm authentication works within the free plan's CPU limits. Test browser device loss on the deployed origin before any cutover. Keep real accounts and saved reports on their original host until migration is separately verified.

