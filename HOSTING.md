# Hosting CloudPulse (Render)

A hosted CloudPulse is safe by default:
- **Login required** on every page and API (`CLOUDPULSE_USER` / `CLOUDPULSE_PASSWORD`, HTTP Basic). It refuses to start in production without a password.
- **Read-only**: Start, Stop, Reboot and Retag return 403 unless you set `CLOUDPULSE_ALLOW_ACTIONS=true`.
- **No SSO on a server**: give it an IAM user with `iam-policy-readonly.json` (describe/get/list and Cost Explorer only) and set `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in Render. Then set `DEMO_MODE=false`.
- Agent pushes (`/api/vendors/<id>/usage`, `/manual`) use their own bearer token, `VENDOR_INGEST_TOKEN`, not the browser login.

## Steps
1. Create the service from `render.yaml` (or New, Web Service: build `npm install && npm --prefix backend install && npm --prefix frontend install --include=dev && npm run build`, start `npm start`).
2. In Render, Environment: set every `sync: false` value that you use. Never commit `.env`.
3. Open the service URL and sign in.

## Things to know
- Free plan sleeps when idle and has **no disk**: saved snapshots and typed-in balances reset on each restart or deploy. A paid plan with a disk keeps them (FOR FOUNDER REVIEW: cost).
- Demo mode replays the last live numbers saved on that server, so on a fresh deploy it shows "No snapshot yet" until Live has run once.
- Cost Explorer lags up to about a day; each request is billed by AWS (about a cent; VERIFY).

# Hosting CloudPulse on Vercel (always on, with an MCP endpoint for Claude)

The whole app (API, dashboard and `/api/mcp`) runs as one Vercel Function (`api/index.mjs`). Every path goes
through it, so the browser login covers the dashboard too. Files: `vercel.json`, `.vercelignore`, `api/index.mjs`.

## What is different from a server
- **No lasting disk.** Caches, saved snapshots and Sarvam/Vobiz day roll-ups go to Redis (Upstash) when
  `KV_REST_API_URL` / `KV_REST_API_TOKEN` are set. Without Redis everything still works, but slower, and history resets.
- **300 s per request** (Fluid compute, Hobby and Pro default). The first cold load of client burn can take longer;
  seed Redis from your laptop (step 5) so it never starts cold.
- **Daily warm-up.** Vercel Cron calls `/api/cron/warm` at 06:00 IST to refresh every source. Hobby allows once a day;
  on Pro you can make it more frequent in `vercel.json`.
- **Plan.** Vercel Hobby is for personal, non-commercial use. A company dashboard needs Pro. FOR FOUNDER REVIEW: cost.

## Steps
1. Import the GitHub repo in Vercel (New Project). Framework: Other. Leave build settings; `vercel.json` sets them.
2. Storage tab: add **Upstash for Redis** (Marketplace) to the project. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Environment Variables (Production), never in git:
   - `CLOUDPULSE_USER`, `CLOUDPULSE_PASSWORD` (dashboard login), `DEMO_MODE=false`
   - `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION=ap-south-1`, `AWS_REGIONS=ap-south-1` (read-only IAM user; no `AWS_PROFILE`)
   - `COST_EXCLUDE_CREDITS=true`, `USD_INR=88`
   - Vendors: `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `SARVAM_APPS_API_KEY`, `SARVAM_ORG_ID`, `SARVAM_WORKSPACE_ID`, `SARVAM_APP_IDS`,
     `SARVAM_AGENT_LABELS`, `SARVAM_VOICE_RATE_INR_PER_MIN=3.15`, `VOIZ_PLATFORM_BASE_URL`, `VOIZ_PLATFORM_KEY`, and any others you use
   - `CLIENTS_JSON`: the contents of `backend/config/clients.json` on one line (client names stay out of git)
   - `CRON_SECRET`, `CLOUDPULSE_MCP_TOKEN`: two different long random strings
4. Deploy. Open the URL and sign in.
5. Seed Redis once from the laptop that has the history:
   `vercel link`, then `vercel env pull .env.vercel`, then `npm run seed:kv`. Delete `.env.vercel` afterwards.
6. Connect Claude:
   - Claude Code: `claude mcp add --transport http cloudpulse https://<app>.vercel.app/api/mcp --header "Authorization: Bearer <CLOUDPULSE_MCP_TOKEN>"`
   - Claude app (custom connector, no headers): URL `https://<app>.vercel.app/api/mcp/<CLOUDPULSE_MCP_TOKEN>`. Treat this URL as a password.
   Tools (all read-only; phone numbers masked; every reply is ANSWER, GAPS, DATA):
   - Clients: `client_burn` (month, day or range), `client_report`, `spend_by_day`, `compare_periods`
   - AWS: `aws_costs`, `aws_daily`, `aws_hourly`, `aws_products`, `resources`
   - Patterns and planning: `usage_patterns`, `forecast`, `cost_optimizer`, `chart` (Vega-Lite spec)
   - Services: `services_spend`, `service_detail`, `health`
   AWS hourly cost needs "hourly granularity" switched on in AWS Billing (paid; FOR FOUNDER REVIEW). AWS savings advice needs the
   `CostSavingsAdviceReadOnly` block of `iam-policy-readonly.json`, and Compute Optimizer switched on (free).
