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
