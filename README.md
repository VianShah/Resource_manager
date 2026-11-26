# `CloudPulse` (`cloudpulse-org`) — Predixion AI Product-Centric AWS Resource, FinOps & Learning Center

A plug-and-play **Product-Centric AWS Resource, FinOps & Learning Command Center** built for **Predixion AI** with **Node.js 22 (Express + AWS SDK v3)** and **React 18 (Vite + Tailwind CSS + Recharts)**. Automatically discovers AWS infrastructure (`EC2`, `ECS`, `RDS`, `S3`, `Lambda`, `ELB`, `NAT Gateway`, `ElastiCache`, `DynamoDB`, `EBS`, `Bedrock AgentCore`, `CodePipeline`), classifies resources and spend into **`LEADX`**, **`VOIZ`**, **`KOLLECT`**, and **`EXTRAS`** (with one-click **Reassign Product Tag**), streams real-time SSE updates, runs predictive FinOps forecasting, and includes an API-key-gated **AWS Learning Center**.

> **Complete Engineering Manual & PDF:** See [`DOCUMENTATION.md`](./DOCUMENTATION.md) and [`CloudPulse-AWS-Documentation.pdf`](./CloudPulse-AWS-Documentation.pdf) for the full Plain-English Non-Technical Guide, system architecture, [`backend/config/product-rules.json`](./backend/config/product-rules.json) classification rules, REST/SSE reference, terminology glossary, **AWS Cost Analysis (May–Oct 2026)**, troubleshooting runbook, and production cloud deployment guide.

---

## How CloudPulse Works (Plain-English Summary for Non-Technical Teams)

- **What it is:** Think of CloudPulse as a live **cloud mission control and utility-bill monitor** built for Predixion AI. Instead of a confusing raw AWS bill filled with technical codes, CloudPulse translates cloud activity into clear business buckets: **`LEADX`**, **`VOIZ`**, **`KOLLECT`**, and **`EXTRAS`** (shared infrastructure).
- **How it works behind the scenes:**
  1. **Connects safely** to Predixion AI's AWS account (`663345616667` via local SSO login) or switches to simulated **Demo Mode** for risk-free walkthroughs.
  2. **Scans running cloud infrastructure** across regions (`EC2`, `ECS` containers, `RDS` & `DynamoDB` databases, `S3` & `EBS` storage, `Bedrock` AI agents, `ElastiCache`, `ELB` load balancers, `NAT` gateways, and `CodePipeline`).
  3. **Sorts every asset into `LEADX`, `VOIZ`, `KOLLECT`, or `EXTRAS`** using AWS tags first, then resource naming conventions, with a **1-click dropdown** to reassign shared items.
  4. **Tracks & forecasts monthly spend** while caching AWS billing API calls for **1 hour** (preventing repeated AWS billing query fees) and streaming live updates via the green **`● Live`** status pill.
- **What users see on screen:** Top **`LEADX` / `VOIZ` / `KOLLECT` / `EXTRAS`** focus cards, KPI spend/budget totals, daily product charts + AI FinOps recommendations, searchable inventory (`Ctrl+K`) with safe Start/Stop/Reboot & CSV/JSON export, and an **AWS Learning Center** Q&A assistant.

---

## Setup Locally via Your Agentic IDE (Fastest Path)

If you cloned **`https://github.com/arpansingha7/CloudPulse.git`** and want an AI coding agent (**Antigravity, Cursor, Claude Code, Windsurf, or Copilot**) to configure **Live AWS SSO (`~/.aws/config`)**, verify credentials (for example an IAM Identity Center profile such as `Account 663345616667` / `AWSAdministratorAccess-663345616667`, or your own AWS account), set `.env` properly, and launch **CloudPulse** with zero bottlenecks, paste this prompt into your IDE:

```text
Read README.md, DOCUMENTATION.md, .env.example, iam-policy.json, package.json, and backend/core/awsCredentials.js.
Help me configure and run CloudPulse locally on this machine against my Live AWS account (using IAM Identity Center SSO / ~/.aws/config, similar to Account 663345616667 with profile AWSAdministratorAccess-663345616667) without any bottlenecks:
1. Verify Node.js (v18+/v22+), npm (9+), and AWS CLI v2 (`aws --version`). On Windows PowerShell, refresh PATH if newly installed tools are not recognized yet.
2. Check if `~/.aws/config` already has an SSO profile or walk me through `aws configure sso` + `aws sso login --profile <MY_PROFILE>` and verify identity with `aws sts get-caller-identity --profile <MY_PROFILE>`. Never hardcode keys in source files.
3. Create `.env` from `.env.example` (using `Copy-Item` on Windows or `cp` on macOS/Linux) and set `DEMO_MODE=false`, `AWS_REGION`, `AWS_REGIONS`, `AWS_PROFILE=<MY_PROFILE>`, `COST_CACHE_TTL_SECONDS=3600`, `COST_EXCLUDE_CREDITS=true` (and remind me to comment out `AWS_PROFILE` only if using raw `AWS_ACCESS_KEY_ID` env vars).
4. Ask if I want to unlock the AWS Learning Center Chatbot by adding `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY` to `.env`.
5. Free ports `4000` and `5173` if occupied, run `npm run setup`, `npm test`, and `npm run build`, then start `npm run dev` and confirm `http://127.0.0.1:5173/` and `http://127.0.0.1:4000/api/health` work cleanly with zero errors.
```

---

## Zero-Bottleneck Step-by-Step Local Setup (Live AWS SSO & Demo Mode)

### 1. Prerequisites
- **Node.js 18+ or 22+ LTS** (`node -v`) and **npm 9+** (`npm -v`)
- **AWS CLI v2** (required for IAM Identity Center / SSO live AWS login):
  - **Windows (PowerShell):**
    ```powershell
    winget install Amazon.AWSCLI
    # Refresh terminal PATH immediately (avoiding IDE restart):
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
    aws --version
    ```
  - **macOS:** `brew install awscli`
  - **Linux:** Official AWS CLI v2 installer (`curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" ...`)

### 2. Clone Repository
```bash
git clone https://github.com/arpansingha7/CloudPulse.git
cd CloudPulse
```

### 3. Configure Live AWS via IAM Identity Center (`SSO` / `~/.aws/config`)
CloudPulse **never accepts or stores hardcoded AWS keys in code**—[`backend/core/awsCredentials.js`](./backend/core/awsCredentials.js) uses AWS SDK v3 `defaultProvider()`.

#### A. Set up your SSO Profile (`~/.aws/config`)
Run:
```bash
aws configure sso
```
Reference layout written into `~/.aws/config` (matching the `663345616667` SSO workflow—replace values with your organization's SSO Start URL, Account ID, Role, and Region):
```ini
[sso-session your-org-sso]
sso_start_url = https://d-xxxxxxxxxx.awsapps.com/start
sso_region = ap-south-1
sso_registration_scopes = sso:account:access

[profile AWSAdministratorAccess-663345616667]
sso_session = your-org-sso
sso_account_id = 663345616667
sso_role_name = AWSAdministratorAccess
region = ap-south-1
output = json
```
> Using custom permission sets instead of Admin? Attach [`iam-policy.json`](./iam-policy.json) for strict least-privilege access (`sts:GetCallerIdentity`, `ec2:*`, `s3:*`, `rds:*`, `lambda:*`, `ce:GetCostAndUsage`, `ce:GetCostForecast`).

#### B. Sign In & Verify Active AWS Identity Before Starting CloudPulse
```bash
aws sso login --profile AWSAdministratorAccess-663345616667
aws sts get-caller-identity --profile AWSAdministratorAccess-663345616667
```
*(Wait until `sts get-caller-identity` returns JSON with your Account ID and assumed-role ARN.)*

> **Critical AWS SDK v3 Precedence Rule:** Whenever `AWS_PROFILE` is set in `.env`, the SDK resolves `~/.aws/config` or `~/.aws/credentials` and **ignores** `AWS_ACCESS_KEY_ID` env vars. If you authenticate with temporary env-var keys instead of SSO, comment out `# AWS_PROFILE=` in `.env`.

### 4. Configure `.env` Properly (Never Commit `.env`)
Create `.env` from `.env.example` *(`.gitignore` already ignores `.env` so credentials/keys are never pushed to GitHub)*:
- **Windows PowerShell:** `Copy-Item .env.example .env`
- **macOS / Linux / Git Bash:** `cp .env.example .env`

#### Live AWS `.env` Example (for SSO Profile like `Account 663345616667` / `ap-south-1`):
```dotenv
PORT=4000
NODE_ENV=development

DEMO_MODE=false
AWS_REGION=ap-south-1
AWS_REGIONS=ap-south-1
AWS_PROFILE=AWSAdministratorAccess-663345616667

COST_CACHE_TTL_SECONDS=3600
COST_EXCLUDE_CREDITS=true

# Optional: Add ONE real LLM API key below to unlock the AWS Learning Center Chatbot
LLM_ENABLED=false
LLM_PROVIDER=builtin
# OPENAI_API_KEY=sk-proj-...
# ANTHROPIC_API_KEY=sk-ant-...
# GEMINI_API_KEY=AIza...
# LLM_API_KEY=

VITE_API_BASE_URL=
```

#### Want Instant Zero-Account Demo Mode Instead?
Keep `.env.example` defaults (`DEMO_MODE=true`)—CloudPulse simulates a realistic multi-region AWS fleet and Cost Explorer billing dataset out of the box.

### 5. Install Dependencies, Verify & Launch
```bash
# 1. Install root, backend, and frontend packages
npm run setup

# 2. Run unit tests (expect 6/6 passing) and production bundle build
npm test
npm run build

# 3. Start Backend (:4000) + Frontend (:5173)
npm run dev
```

Open **`http://127.0.0.1:5173/`** (recommended on Windows to avoid IPv6 `[::1]` delays) or **`http://localhost:5173/`**.
- **Unified Production Single-Port UI:** **`http://localhost:4000/`** (available once `npm run build` completes).
- **Health Endpoint:** **`http://127.0.0.1:4000/api/health`** → confirms `"status": "ok"`, `"app": "CloudPulse"`, detected AWS account & active plugins.

#### Port Conflict Quick Fix (`EADDRINUSE` on `4000` or `5173`)
- **Windows PowerShell:**
  ```powershell
  Get-NetTCPConnection -LocalPort 4000,5173 -ErrorAction SilentlyContinue | Select-Object LocalPort,OwningProcess
  # Stop-Process -Id <PID> -Force
  ```
- **macOS / Linux:** `lsof -ti:4000,5173 | xargs kill -9`

---

## Alternative Launch Methods

### Option B — One-Command Setup Script (macOS / Linux / WSL / Git Bash)
```bash
chmod +x setup.sh && ./setup.sh
```

### Option C — Docker Compose (Zero Local Node Setup)
```bash
cp .env.example .env
# Edit .env with DEMO_MODE=false + AWS_PROFILE + any LLM key
docker compose up -d --build
```
- Frontend (Nginx with SSE buffering disabled): **`http://localhost:3000`**
- Backend API: **`http://localhost:4000`**
- Mounts `~/.aws:/root/.aws:ro` read-only and persists `cost_cache_data` in `/app/data`.

---

## Product-Centric Classification (`LEADX`, `VOIZ`, `KOLLECT`, `EXTRAS`)

Configured in [`backend/config/product-rules.json`](./backend/config/product-rules.json) and enforced by [`backend/core/productClassifier.js`](./backend/core/productClassifier.js):
1. **Manual Override (`Reassign Product`):** Overrides applied from the table or Inspector Drawer (`POST /api/resources/:service/:id/product`).
2. **Core Product AWS Tags:** `Product`, `Project`, `App`, `Application`, `CostCenter`, `Service`, `Role`, or `Workload` (case-insensitive, evaluated across core products before `EXTRAS` so shared platform tags never mask product tags/names).
3. **Resource Naming Prefixes & Keywords:** `leadx-*` / `predixion-leadx*` → **LEADX**, `voiz-*` / `livekit*` → **VOIZ**, `kollect-*` / `collections*` → **KOLLECT**.
4. **Fallback (`EXTRAS`):** Shared NAT Gateways, staging/dev, or untagged infrastructure group under **EXTRAS** with inline 1-click reassignment.

---

## Unlocking the AWS Learning Center Chatbot

Inside CloudPulse, click **`AWS Learning Center`** in the header (or press `Ctrl+K` → **Open AWS Learning Center**):
- **AWS Reference & Search Library:** Works locally at `$0` with zero keys (14 curated AWS architecture, CLI & FinOps guides).
- **AWS-Only LLM Doubts Chatbot:** Answers doubts **only through a live LLM** once one key is configured in root `.env` (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` / `GOOGLE_API_KEY`, or `LLM_API_KEY`), enforcing strict AWS-only guardrails. After saving `.env`, click **Re-check `.env` Key** right in the UI.

---

## Extending with New AWS Service Plugins

Drop a new `.js` adapter into [`backend/plugins/`](./backend/plugins) exporting `{ id, name, category, supportedActions, listResources, performAction }`—[`backend/core/pluginRegistry.js`](./backend/core/pluginRegistry.js) auto-discovers and mounts it on startup. See [`DOCUMENTATION.md`](./DOCUMENTATION.md) for the complete plugin template and Future Cloud Deployment Guide.
