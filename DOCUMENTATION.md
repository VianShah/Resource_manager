# `CloudPulse` — Complete Engineering, FinOps, Learning Center & Setup Manual

> **Zero-Bottleneck One-Stop Reference for Any System, Operator, or AI IDE**
> This document contains every single step to install, configure, troubleshoot, extend, deploy, and operate **CloudPulse** (AWS Resource, FinOps & AWS-Only Learning Command Center) on Windows, macOS, Linux, or Docker without bottlenecks—plus full REST/SSE APIs, AWS terminology glossary, Cost Analysis (May–Oct 2026), and copy-paste prompts.

---

## Table of Contents
0. [Plain-English Guide for Non-Technical Readers ("How It Works")](#0-plain-english-guide-for-non-technical-readers-how-it-works)
1. [System Overview & Architecture](#1-system-overview--architecture)
2. [Complete Project Structure & File Inventory](#2-complete-project-structure--file-inventory)
3. [Zero-Bottleneck Local Setup Guide (Windows, macOS, Linux & Docker)](#3-zero-bottleneck-local-setup-guide-windows-macos-linux--docker)
4. [AWS Credentials, SSO & Least-Privilege IAM Policy](#4-aws-credentials-sso--least-privilege-iam-policy)
5. [Environment Variables Reference](#5-environment-variables-reference)
6. [Backend REST API & Real-Time SSE Specification](#6-backend-rest-api--real-time-sse-specification)
7. [Extending with New AWS Service Plugins](#7-extending-with-new-aws-service-plugins)
8. [Frontend Command Center, AWS Branding & Learning Center Guide](#8-frontend-command-center-aws-branding--learning-center-guide)
9. [Complete AWS, FinOps & Architecture Terminology Glossary](#9-complete-aws-finops--architecture-terminology-glossary)
10. [AWS Cost Analysis (May 1 – Oct 31, 2026) & Live Baseline](#10-aws-cost-analysis-may-1--oct-31-2026--live-baseline)
11. [Troubleshooting Runbook](#11-troubleshooting-runbook)
12. [Future Production & Cloud Deployment Guide](#12-future-production--cloud-deployment-guide)
13. [Prompt Library ("Prompt to Do Anything")](#13-prompt-library-prompt-to-do-anything)

---

## 0. Plain-English Guide for Non-Technical Readers ("How It Works")

Use this section whenever explaining **CloudPulse** to founders, finance leads, operations managers, or clients without technical cloud jargon.

### The 15-Second Summary
**CloudPulse** is a live **cloud mission control and utility-bill monitor** built specifically for **Predixion AI**.  
Think of Amazon Web Services (AWS) like a giant office building running servers, databases, storage drives, and AI tools 24/7. Normally, AWS sends a raw, technical bill listing cryptic services (*ECS*, *RDS*, *ELB*, *S3*, *Bedrock*). **CloudPulse translates that clutter into a clean business dashboard** organized by Predixion AI's actual products: **`LEADX`**, **`VOIZ`**, **`KOLLECT`**, and **`EXTRAS`** (shared infrastructure).

### The Problem It Solves
- **Before CloudPulse:** Leadership saw technical line items on AWS invoices and could not tell **which business product** drove the spend, while engineers had to open multiple AWS screens across regions just to check what was running or left switched on.
- **With CloudPulse:** Every active and stopped cloud resource is automatically discovered, sorted into its product line, priced out clearly, and controllable from **one command center**.

### How CloudPulse Works (4 Simple Steps)
1. **Connects Safely to AWS (or Runs in Practice Mode):**
   - **Live AWS Mode:** Connects securely using your authorized AWS login (such as `Account 663345616667` via local SSO). No static passwords live inside the code, and nothing changes in AWS unless someone confirms an action.
   - **Demo Mode:** Can switch to simulated sample data at any moment for risk-free demos or training.
2. **Discovers Everything Running in the Cloud:**
   - Scans AWS across active regions (`ap-south-1` Mumbai, `us-east-1`, etc.) to inventory virtual servers (`EC2`), app containers (`ECS`), databases (`RDS`, `DynamoDB`), file storage (`S3`, `EBS`), AI agents (`Bedrock AgentCore`), caches (`ElastiCache`), traffic balancers (`ELB`, `NAT Gateway`), and deployment pipelines (`CodePipeline`).
3. **Automatically Sorts Resources Into 4 Product Buckets:**
   - **`LEADX`:** Automated calling & lead ingestion platform.
   - **`VOIZ`:** Conversational & voice AI infrastructure (including LiveKit media nodes & Bedrock voice agents).
   - **`KOLLECT`:** Collections & recovery product suite.
   - **`EXTRAS`:** Shared company networking, observability, staging/dev, or unlabelled items (with a **1-click dropdown** to move any item into `LEADX`, `VOIZ`, or `KOLLECT`).
   - *Sorting logic:* CloudPulse first checks official AWS labels ("tags") for core products, then checks resource names (for example `predixion-leadx-preprod` maps straight to `LEADX`), and finally places shared or untagged items into `EXTRAS`.
4. **Tracks Spend Without Wasting Money & Streams Live Updates:**
   - Pulls official billing history, calculates hourly/monthly run-rate, projects end-of-month cost, and caches AWS billing queries for **1 hour** so refreshing the dashboard does not trigger extra AWS Cost Explorer query fees.
   - The green **`Live`** badge on the top left streams instant updates (such as server start/stop/reboot changes or product reassignments) without manual page reloads.

### Guided Tour of What You See on Screen
- **Two-Row Command Header:** Row 1 shows the **CloudPulse** logo, real-time **`● Live`** status pill, **AWS Command Center / AWS Learning Center** tabs, and active account status. Row 2 directly below provides Account Scope, AWS Regions, `Ctrl+K` Search, **AI FinOps** shortcut, `Demo / Live AWS` toggle, **Refresh**, and **Export (`CSV` / `JSON`)**.
- **Top Product Cost Center Cards (`LEADX`, `VOIZ`, `KOLLECT`, `EXTRAS`):** Shows each product's spend so far this month, projected monthly run-rate, share of company spend, and active service counts. Clicking any card filters the entire dashboard to focus on that product.
- **KPI Summary & Daily Charts:** Month-to-Date Spend, End-of-Month Forecast against budget, Active Fleet breakdown, #1 Cost Driver, daily product/service charts, and **AI FinOps Insights** (unusual spend alerts & savings suggestions).
- **Resource Table & Inspector Drawer:** Filterable, grouped list of every cloud asset with start/stop/reboot controls, 1-click product reassignment, and downloadable `CSV`/`JSON` reports for finance teams.
- **AWS Learning Center Tab:** Built-in AWS guide library plus an **AWS-only AI Q&A assistant** (activated whenever an LLM API key is configured in `.env`).

> **Meeting One-Liner:** *"CloudPulse connects to our AWS account, discovers every cloud service we're paying for, automatically sorts all servers and costs under **LEADX**, **VOIZ**, **KOLLECT**, and **Shared Infrastructure (EXTRAS)**, and gives us live spend tracking, monthly forecasts, and cost controls on one screen."*

---

## 1. System Overview & Architecture

**CloudPulse** is a plug-and-play **AWS Interactive Resource, FinOps Cost Manager & AWS Learning Center** built with:
- **Backend:** Node.js 22 (ESM), Express 4, and modular **AWS SDK v3** adapters (`@aws-sdk/client-ec2`, `ecs`, `s3`, `rds`, `lambda`, `elastic-load-balancing-v2`, `elasticache`, `dynamodb`, `resource-groups-tagging-api`, `cost-explorer`, `sts`, `@aws-sdk/credential-provider-node`).
- **Frontend:** React 18, Vite 5, Tailwind CSS 3, Lucide Icons, and Recharts 2—styled exclusively in pure dark Obsidian (`#09090B` canvas, `#111114` cards, `#27272A` hairlines) with prominent **CloudPulse AWS Branding (`#FF9900` AWS Orange & `#252F3E` AWS Squid Ink)**.
- **Real-Time Sync:** Server-Sent Events (SSE) on `/api/events` and `/api/stream` streaming live EC2 state transitions (`pending` → `running`, `stopping` → `stopped`, `rebooting` → `running`), inventory sync events, product reassignments, and mode switches.
- **Product Classification Engine:** Configurable rules (`backend/config/product-rules.json` + `backend/core/productClassifier.js`) mapping every AWS resource and spend stream into **Predixion AI** product lines (**`LEADX`**, **`VOIZ`**, **`KOLLECT`**, and **`EXTRAS`**) via manual override, core AWS tags (`Product`/`Project`/`App`/`Application`/`CostCenter`/`Service`/`Role`/`Workload`), naming prefixes/keywords, and fallback—with one-click **Reassign Product Tag** (`POST /api/resources/:service/:id/product`).
- **FinOps Intelligence:** 1-hour dual-layer Cost Explorer caching (`memory` + `backend/data/cost-cache.json`), Gross vs. Net (`RECORD_TYPE` Credit/Refund) filtering, statistical Z-score anomaly detection, remaining-month trajectory forecasting, right-sizing recommendations, and a pluggable FinOps AI Copilot (`builtin` statistical engine at \$0, with optional `openai`, `anthropic`, or `bedrock` adapters).
- **AWS Learning Center:** Curated local AWS & FinOps Reference Search Library paired with an **AWS-Only LLM Doubts Chatbot** (`backend/core/learningCenter.js`) that answers questions **exclusively through a real LLM when an LLM API key is configured in `.env`** (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `LLM_API_KEY`) and enforces strict AWS-only guardrails.

```mermaid
flowchart LR
  UI["CloudPulse UI (:5173)<br/>AWS Command Center + Learning Center"] -->|"REST /api/* & SSE"| PROXY["Vite Proxy / Nginx<br/>(proxy_buffering off)"]
  PROXY --> API["Express Server (:4000)<br/>backend/server.js"]
  API --> CREDS["awsCredentials.js<br/>AWS SDK defaultProvider() + STS"]
  API --> REG["pluginRegistry.js<br/>Auto-loads backend/plugins/*.js"]
  API --> COST["costService.js<br/>1-Hr Cache + Excl. Credits"]
  API --> AI["aiAdvisor.js + learningCenter.js<br/>FinOps AI & AWS-Only LLM Tutor"]
  API --> SSE["sseEmitter.js<br/>/api/events & /api/stream"]
  REG --> EC2["ec2.js (Start/Stop/Reboot)"]
  REG --> S3["s3.js (Buckets + Tags)"]
  REG --> RDS["rds.js (DB Instances)"]
  REG --> LMB["lambda.js (Functions)"]
  REG --> PRICE["pricingEstimator.js<br/>Est. $/hr & $/mo"]
  API -->|"Demo Mode"| DEMO["demoData.js<br/>Simulated AWS & Stateful EC2"]
  CREDS -->|"Live Mode"| AWS["Live AWS Account<br/>(~/.aws, SSO, Env, IAM Role)"]
```

---

## 2. Complete Project Structure & File Inventory

```text
.
├── .env.example                 # Template environment configuration (safe to commit)
├── .env                         # Local machine runtime config (gitignored; never commit)
├── .gitignore                   # Ignores node_modules, .env, frontend/dist, backend/data/*.json
├── DOCUMENTATION.md             # This complete one-stop engineering & FinOps manual
├── README.md                    # Concise quick-start overview
├── docker-compose.yml           # Multi-container orchestration (backend :4000, nginx :3000)
├── iam-policy.json              # Copy-paste least-privilege IAM policy JSON
├── package.json                 # Root scripts: setup, dev, build, start, test
├── setup.sh                     # Unix/WSL/Git-Bash one-command setup & dev starter
├── backend/
│   ├── Dockerfile               # Node 22 Alpine backend container image
│   ├── package.json             # Express + AWS SDK v3 dependencies
│   ├── server.js                # Express app factory (createApp), API routes & static dist fallback
│   ├── config/
│   │   └── product-rules.json   # Predixion AI classification rules (LeadX, Kollect, Voiz, Extras)
│   ├── core/
│   │   ├── aiAdvisor.js         # Forecast curves, Z-score anomalies, savings recs & LLM Copilot
│   │   ├── awsCredentials.js    # Standard AWS SDK defaultProvider() + STS GetCallerIdentity probe
│   │   ├── awsTagUpdater.js     # Persists reassigned Product=<name> tags onto EC2/RDS/S3/Lambda/NAT
│   │   ├── costService.js       # Cost Explorer wrapper (us-east-1) + 1-hour memory/disk TTL cache
│   │   ├── demoData.js          # Realistic Predixion AI multi-product demo resources & MTD spend
│   │   ├── exportFormatter.js   # RFC 4180 CSV + product & cost summary formatter
│   │   ├── learningCenter.js    # Curated AWS library search + API-key-gated AWS-only LLM tutor
│   │   ├── pluginRegistry.js    # Auto-discovers backend/plugins/*.js and runs ProductClassifier
│   │   ├── pricingEstimator.js  # Attaches estimatedHourlyUsd, estimatedMonthlyUsd (EC2/RDS/S3/Lambda/ECS/ELB/NAT)
│   │   ├── productClassifier.js # Priority rule classifier & product cost portfolio aggregator
│   │   └── sseEmitter.js        # SSE client registry, 15s heartbeats & 50-event ring buffer
│   ├── data/                    # Runtime persistent Cost Explorer cache & product overrides
│   ├── plugins/
│   │   ├── _infraNetwork.js     # Supplemental NAT Gateway / ECS / ELB discovery helper
│   │   ├── ec2.js               # EC2 DescribeInstances + Start/Stop/Reboot + live AWS poller
│   │   ├── lambda.js            # Lambda ListFunctions + ListTags
│   │   ├── rds.js               # RDS DescribeDBInstances + TagList
│   │   └── s3.js                # S3 ListBuckets + GetBucketLocation + regional GetBucketTagging
│   └── tests/
│       └── backend.test.js      # Node built-in test runner suite (plugin, cache, SSE, AI, CSV)
└── frontend/
    ├── Dockerfile               # Multi-stage Vite build -> Nginx 1.27 Alpine
    ├── index.html               # Dark #09090B surface, SVG favicon, stale Service Worker cleanup
    ├── nginx.conf               # Reverse proxy (/api/events & /api/stream with buffering off)
    ├── package.json             # React 18, Vite 5, Tailwind 3, Lucide, Recharts
    ├── postcss.config.js
    ├── tailwind.config.js       # AWS Brand colors (aws-orange #FF9900, aws-ink #252F3E) & Inter/Mono
    ├── vite.config.js           # host: true, port 5173, /api proxy -> 127.0.0.1:4000
    └── src/
        ├── App.jsx              # Main Command Center orchestrating state, SSE, modals & panels
        ├── index.css            # Pure dark obsidian variables (#09090B / #111114 / #27272A)
        ├── main.jsx             # React root + RootErrorBoundary
        ├── api/client.js        # REST fetch helpers & EventSource SSE subscription
        ├── hooks/
        │   └── useCloudPulseStream.js # Real-time SSE hook + live ticking "Updated Xs ago" clock
        ├── utils/exportUtils.js # Triggers CSV/JSON file download via /api/export
        └── components/
            ├── ActionModal.jsx      # Start/Stop/Reboot confirmation + typed Prod Guard
            ├── AiInsightsPanel.jsx  # Savings Radar + Interactive CloudPulse AI Copilot
            ├── AwsLearningCenter.jsx # Searchable AWS guides + .env-key-gated AWS-Only LLM Chatbot
            ├── CommandPalette.jsx   # Global Ctrl+K / Cmd+K quick-jump & action launcher
            ├── CostCharts.jsx       # Daily/Cumulative/AI Forecast + Donut + Fleet & Anomaly Radar
            ├── EventStream.jsx      # Filterable live SSE event feed (All/Transitions/Syncs)
            ├── HeaderBar.jsx        # CloudPulse [AWS] [Predixion AI] Brand, Nav Tabs, Regions, Ctrl+K, Export
            ├── KpiCards.jsx         # 4 Bento KPIs + 14D Sparkline + Used-vs-Future Outlook Strip
            ├── ProductPortfolioCards.jsx # 4 Click-to-Focus Product Cost Cards (LeadX, Kollect, Voiz, Extras)
            ├── ResourceDrawer.jsx   # Slide-over inspector (7D profile, CPU/Mem sparkline, Reassign Product, SSE)
            └── ResourceTable.jsx    # Product-grouped accordion table, filters, sortable columns, inline Reassign
```

---

## 3. Zero-Bottleneck Local Setup Guide (Windows, macOS, Linux & Docker)

Follow these exact steps in order so CloudPulse runs cleanly on **any new laptop, VM, or AI IDE** with zero permission, PATH, port, or environment bottlenecks.

### Step 1: Verify & Install Prerequisites
1. **Node.js 18+ or 22+ LTS & npm 9+:**
   - **Check existing install:** Run `node -v` and `npm -v`.
   - **Windows (PowerShell):**
     ```powershell
     winget install OpenJS.NodeJS.LTS
     $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
     node -v
     ```
   - **macOS (Homebrew):** `brew install node@22 && node -v`
   - **Ubuntu / Debian Linux:** `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs && node -v`
2. **Optional — AWS CLI v2** *(only required if connecting a live AWS SSO account; skipped for Demo Mode)*:
   - Windows: `winget install Amazon.AWSCLI` (then refresh `PATH` as shown above or restart terminal)
   - macOS: `brew install awscli`
3. **Optional — Git & Docker Desktop** *(needed for Method C Docker Compose)*.

### Step 2: Clone Repository & Create `.env` Safely
- **Windows (PowerShell):** *(Note: use `Copy-Item` instead of Unix `cp` variations, and avoid Notepad saving `.env.txt`!)*
  ```powershell
  git clone https://github.com/arpansingha7/CloudPulse.git
  Set-Location CloudPulse
  Copy-Item .env.example .env
  ```
- **macOS / Linux / WSL / Git Bash:**
  ```bash
  git clone https://github.com/arpansingha7/CloudPulse.git
  cd CloudPulse
  cp .env.example .env
  ```
> [!TIP]
> **Windows Path Tip:** Avoid syncing `node_modules` inside aggressive antivirus/OneDrive folders if installs stall—or close stray Node processes before installing. Always verify `.env` has no `.txt` extension (`Get-Item .env`).

### Step 3: Choose Operating Mode (Demo vs. Live AWS) & Optional LLM Key
1. **Instant Preview (`DEMO_MODE=true` — Default):** Zero AWS account or credentials needed. Simulated EC2, S3, RDS, Lambda, and Cost Explorer telemetry works out of the box.
2. **Connect Live AWS (`DEMO_MODE=false`):** Edit `.env` to set `DEMO_MODE=false`, `AWS_REGION=ap-south-1` (your primary region), `AWS_REGIONS=ap-south-1,us-east-1,us-west-2,eu-west-1`, and follow [Section 4](#4-aws-credentials-sso--least-privilege-iam-policy) for SSO login or temporary keys.
3. **Unlock the AWS Learning Center LLM Chatbot (Optional):**
   - Local **AWS Reference Search** always works offline at \$0.
   - The **AWS-Only LLM Chatbot** activates **ONLY when an LLM API key is set in `.env`** (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `LLM_API_KEY`):
     ```dotenv
     # Add ONE real key in root .env (leave commented to keep chatbot locked):
     OPENAI_API_KEY=sk-proj-...
     # ANTHROPIC_API_KEY=sk-ant-...
     # GEMINI_API_KEY=AIza...
     ```
   - You can add/edit the key anytime and click **`Re-check .env Key`** inside the **AWS Learning Center** UI (no full restart needed!).

### Step 4: Install Dependencies & Clear Occupied Ports
- **Install all workspaces (root, `backend/`, `frontend/`):**
  ```bash
  npm run setup
  ```
  *(If Windows reports transient `EPERM` or network lock on `npm install`, re-run cleanly outside restricted sandboxes or close background IDEs locking `node_modules`.)*
- **Clear stale listeners if ports `4000` or `5173` are already in use:**
  - **Windows PowerShell:**
    ```powershell
    Get-NetTCPConnection -LocalPort 4000,5173 -ErrorAction SilentlyContinue | Select-Object LocalPort,OwningProcess
    # Stop-Process -Id <PID> -Force
    ```
  - **macOS / Linux:** `lsof -ti:4000,5173 | xargs kill -9`

### Step 5: Verify Build, Tests & Start CloudPulse
- **Run unit test suite & frontend production build:**
  ```bash
  npm test
  npm run build
  ```
  Confirm `5/5` backend unit tests pass (`backend/tests/backend.test.js`) and Vite outputs `frontend/dist`.
- **Launch dev servers (Backend `:4000` + Frontend `:5173`):**
  ```bash
  npm run dev
  ```
   - Open **`http://127.0.0.1:5173/`** *(recommended on Windows)* or **`http://localhost:5173/`**.
   - Unified single-port production UI (after `npm run build`) is also served directly at **`http://localhost:4000/`**.
   - Sanity check API JSON: open **`http://127.0.0.1:4000/api/health`** → confirm `"status":"ok"` and `"app":"CloudPulse"`.

### Alternative Method B — One-Command Setup Script (macOS / Linux / WSL / Git Bash)
```bash
chmod +x setup.sh && ./setup.sh
```

### Alternative Method C — Docker Compose (Zero Local Node Setup)
```bash
cp .env.example .env
docker compose up -d --build
```
- Frontend (Nginx): **`http://localhost:3000`**
- Backend API: **`http://localhost:4000`**
- Passes `.env` LLM & AWS env vars cleanly, mounts `~/.aws:/root/.aws:ro` read-only, and persists `cost_cache_data` in `/app/data`.

---

## 4. AWS Credentials, SSO & Least-Privilege IAM Policy

The backend **never accepts or stores hardcoded AWS access keys in code**. [`backend/core/awsCredentials.js`](backend/core/awsCredentials.js) uses AWS SDK v3's `defaultProvider()` credential chain:
1. Environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`) — **only when `AWS_PROFILE` is NOT set** (see note below).
2. IAM Identity Center (SSO) profiles in `~/.aws/config` (`@aws-sdk/credential-provider-sso`).
3. Shared INI profiles in `~/.aws/credentials` (`@aws-sdk/credential-provider-ini`).
4. Container / Web Identity / EC2 Instance Metadata IAM Roles (`timeout: 500ms`, `maxRetries: 0` so non-EC2 laptops fail fast).

> **Critical AWS SDK v3 Precedence Rule:**
> In `@aws-sdk/credential-provider-node`, if `AWS_PROFILE` is set in `.env` or your shell, the SDK **skips** `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` environment variables (`fromEnv`) and resolves the named profile instead. If you authenticate via `$env:AWS_ACCESS_KEY_ID` temporary keys, comment out `# AWS_PROFILE=...` in `.env`.

### Option 1: AWS CLI v2 + IAM Identity Center (SSO) — Recommended
1. **Install AWS CLI v2:**
   - **Windows (PowerShell):** `winget install Amazon.AWSCLI`
     *(If inside an already-open IDE terminal, reload `PATH` or restart the IDE:)*
     ```powershell
     $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
     ```
   - **macOS:** `brew install awscli`
   - **Linux:** Official AWS CLI v2 zip installer.
2. **Configure SSO:**
   ```bash
   aws configure sso
   ```
   Example answers (for account `663345616667`):
   - **SSO session name:** `predixion-sso`
   - **SSO start URL:** `https://d-9f6757a3b2.awsapps.com/start` *(your AWS Access Portal URL)*
   - **SSO region:** `ap-south-1` *(the region where IAM Identity Center is hosted)*
   - **Account / Role:** Select your account & permission set (e.g., `AWSAdministratorAccess` or a custom role with [`iam-policy.json`](iam-policy.json))
   - **Default client Region:** `ap-south-1`
   - **CLI profile name:** `AWSAdministratorAccess-663345616667`
3. **Refresh expired sessions anytime:**
   ```bash
   aws sso login --profile AWSAdministratorAccess-663345616667
   aws sts get-caller-identity --profile AWSAdministratorAccess-663345616667
   ```

### Option 2: Temporary Keys Without Installing AWS CLI
1. Open your AWS Access Portal → click **Access keys** next to your Account/Role.
2. Copy the `[...]` profile block into `~/.aws/credentials` (`C:\Users\<user>\.aws\credentials`) under `[<AWS_PROFILE>]`, **or** export `$env:AWS_ACCESS_KEY_ID`, `$env:AWS_SECRET_ACCESS_KEY`, `$env:AWS_SESSION_TOKEN` in your terminal after commenting out `AWS_PROFILE` in `.env`.

### Minimum Least-Privilege IAM Policy ([`iam-policy.json`](iam-policy.json))
```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "IdentityDetection",
      "Effect": "Allow",
      "Action": ["sts:GetCallerIdentity"],
      "Resource": "*"
    },
    {
      "Sid": "ResourceInventoryReadOnly",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeInstances",
        "ec2:DescribeRegions",
        "ec2:DescribeNatGateways",
        "ec2:DescribeVolumes",
        "s3:ListAllMyBuckets",
        "s3:GetBucketLocation",
        "s3:GetBucketTagging",
        "rds:DescribeDBInstances",
        "rds:ListTagsForResource",
        "lambda:ListFunctions",
        "lambda:ListTags",
        "ecs:ListClusters",
        "ecs:ListServices",
        "ecs:DescribeServices",
        "ecs:DescribeTaskDefinition",
        "elasticloadbalancing:DescribeLoadBalancers",
        "elasticloadbalancing:DescribeTags",
        "elasticache:DescribeCacheClusters",
        "elasticache:ListTagsForResource",
        "dynamodb:ListTables",
        "dynamodb:DescribeTable",
        "dynamodb:ListTagsOfResource",
        "tag:GetResources"
      ],
      "Resource": "*"
    },
    {
      "Sid": "EC2LifecycleActions",
      "Effect": "Allow",
      "Action": [
        "ec2:StartInstances",
        "ec2:StopInstances",
        "ec2:RebootInstances"
      ],
      "Resource": "*"
    },
    {
      "Sid": "CostExplorerAnalytics",
      "Effect": "Allow",
      "Action": [
        "ce:GetCostAndUsage",
        "ce:GetCostForecast"
      ],
      "Resource": "*"
    }
  ]
}
```

---

## 5. Environment Variables Reference

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Express API & static fallback server port. |
| `NODE_ENV` | `development` | Standard Node environment (`development` / `production`). |
| `DEMO_MODE` | `true` | `true` serves simulated resources & costs; `false` connects live AWS. |
| `AWS_REGION` | `us-east-1` | Primary fallback region for STS/default client calls. |
| `AWS_REGIONS` | `us-east-1,us-west-2,eu-west-1,ap-south-1` | Comma-separated regions scanned for EC2/RDS/Lambda and filtered for S3. |
| `AWS_PROFILE` | *(unset)* | Named profile in `~/.aws/config` or `~/.aws/credentials`. |
| `COST_CACHE_TTL_SECONDS` | `3600` | Cost Explorer response TTL in seconds (1 hr prevents API charges/throttling). |
| `COST_EXCLUDE_CREDITS` | `true` | Excludes `RECORD_TYPE` `Credit` & `Refund` by default so gross workload usage is visible. |
| `MONTHLY_BUDGET_USD` | *(auto)* | Optional monthly budget threshold for the KPI Forecast progress bar. |
| `LLM_ENABLED` | `false` | Set `true` to route FinOps Copilot (`/api/ai/ask`) through an external LLM instead of the \$0 statistical engine. |
| `LLM_PROVIDER` | `builtin` | `builtin`, `openai`, `anthropic`, `gemini`, or `bedrock` (also selects preferred provider in Learning Center). |
| `OPENAI_API_KEY` / `OPENAI_MODEL` / `OPENAI_BASE_URL` | *(unset)* | Unlocks AWS Learning Center LLM & optional OpenAI FinOps Copilot (default model `gpt-4o-mini`). |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | *(unset)* | Unlocks AWS Learning Center LLM & optional Anthropic Copilot (default `claude-3-5-sonnet-latest`). |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | *(unset)* | Google Gemini key (`GOOGLE_API_KEY` alias supported) unlocking AWS Learning Center LLM (default `gemini-2.5-flash`). |
| `LLM_API_KEY` / `LLM_MODEL` / `LLM_BASE_URL` | *(unset)* | Generic LLM API key auto-detecting `sk-ant-*` (Anthropic), `AIza*` (Gemini), or OpenAI-compatible endpoints. |
| `LEARNING_CENTER_LLM_ENABLED` | *(auto)* | Automatically `true` whenever a valid LLM API key exists in `.env`; set `false` to lock chatbot explicitly. |
| `BEDROCK_MODEL_ID` | *(unset)* | Target model ID when configuring Amazon Bedrock adapter. |
| `VITE_API_BASE_URL` | `""` | Leave empty in local dev/Docker so relative `/api` paths use Vite/Nginx proxy. |

---

## 6. Backend REST API & Real-Time SSE Specification

| Method & Path | Purpose & Parameters | Notes |
| --- | --- | --- |
| `GET /api/health` | Returns server status, `demoMode`, detected `credentials`, loaded `plugins`, `defaultRegions`, `availableRegions`, `sseClients`. | Probed with IPv4-first DNS + 30s credential cache. |
| `GET /api/plugins` | Lists registered service adapters and supported actions. | Auto-populated from `backend/plugins/*.js`. |
| `GET /api/resources` | Query `?regions=ap-south-1&services=ec2,s3&product=LeadX&search=...&status=...&notify=true`. | Uses 45s warm cache; attaches `product`, `classificationSource`, `productSummary`, and cost estimates. |
| `GET /api/products` | Query `?regions=...&excludeCredits=true\|false`. | Returns Predixion AI Product Portfolio summary (`LeadX`, `Kollect`, `Voiz`, `Extras`), `dailyProductSpend`, and `rules`. |
| `POST /api/resources/:service/:id/action` | Body: `{ "action": "start" \| "stop" \| "reboot", "region": "ap-south-1" }`. | Returns `202 Accepted`; invalidates inventory cache; emits SSE `resource:updated` transitions. |
| `POST /api/resources/:service/:id/product` | Body: `{ "product": "LeadX" \| "Kollect" \| "Voiz" \| "Extras", "region": "ap-south-1" }`. | Updates AWS `Product` tag / local override, clears inventory cache, and emits SSE `resource:updated`. |
| `GET /api/costs` | Query `?forceRefresh=true&excludeCredits=true\|false`. | Calls Cost Explorer in **`us-east-1`**; caches `gross` and `net` separately for `COST_CACHE_TTL_SECONDS`. |
| `GET /api/insights` | Query `?regions=...&excludeCredits=true\|false`. | Returns `forecastSeries` (actual + future dotted trajectory + confidence bounds), `anomalies`, `recommendations`, `savingsOpportunityUsd`, `burnPattern`, `llmStatus`. |
| `POST /api/ai/ask` | Body: `{ "prompt": "...", "regions": [...], "excludeCredits": true }`. | Grounded in live inventory & Cost Explorer metrics; falls back gracefully to deterministic FinOps engine. |
| `GET /api/learning/status` | Returns AWS Learning Center LLM key lock state, active provider/model, and supported `.env` vars. | `enabled: false, requiresApiKey: true` when no LLM key is in `.env`. |
| `POST /api/learning/reload-env` | Re-reads LLM key variables from root `.env` live without restarting Node. | Updates `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` / `LLM_API_KEY` in-process. |
| `GET /api/learning/topics` | Query `?q=...&category=...`. | Searches 14+ curated AWS & FinOps guides locally at \$0 regardless of LLM key status. |
| `POST /api/learning/ask` | Body: `{ "prompt": "...", "history": [...] }`. | Returns **503 `LLM_API_KEY_REQUIRED`** without a `.env` key; answers strictly AWS-only doubts via live LLM when unlocked. |
| `POST /api/mode` | Body: `{ "demoMode": true \| false }`. | Validates live credentials via `STS GetCallerIdentity` before allowing `demoMode: false`; emits SSE `mode:changed`. |
| `GET /api/export` | Query `?format=csv\|json&regions=...&services=...&status=...&search=...`. | Streams downloadable RFC 4180 CSV (with cost summary footer) or JSON snapshot. |
| `GET /api/events` & `GET /api/stream` | Server-Sent Events (SSE) real-time stream. | Events: `connected`, `resource:updated`, `inventory:synced`, `mode:changed`, `heartbeat` (15s). |
| `GET /api/events/recent` | Returns up to 30 buffered historical SSE events. | Hydrates the Event Stream UI on page load. |

---

## 7. Extending with New AWS Service Plugins

[`backend/core/pluginRegistry.js`](backend/core/pluginRegistry.js) dynamically scans every `*.js` file inside `backend/plugins/` (skipping files prefixed with `_`). To add a new AWS service (e.g., **ECS** or **ElastiCache**):

1. Install the SDK package in `backend/`: `npm --prefix backend install @aws-sdk/client-ecs`
2. Create `backend/plugins/ecs.js`:
   ```javascript
   import { ECSClient, ListClustersCommand } from '@aws-sdk/client-ecs';

   export default {
     id: 'ecs',
     name: 'ECS Clusters',
     category: 'Containers',
     global: false,
     supportedActions: [], // Optional: ['scale'] with performAction()

     async listResources({ regions = [], demoMode = true, mockStore }) {
       if (demoMode) return mockStore.getServiceResources('ecs', regions);
       const scanRegions = regions.length > 0 ? regions : ['us-east-1'];
       const resources = [];
       for (const region of scanRegions) {
         const client = new ECSClient({ region });
         const resp = await client.send(new ListClustersCommand({}));
         for (const arn of resp.clusterArns || []) {
           const name = arn.split('/').pop();
           resources.push({
             id: name,
             name,
             service: 'ecs',
             serviceName: 'ECS',
             type: 'ECS Cluster',
             region,
             status: 'Active',
             launchTime: null,
             tags: {},
             actions: [],
             metadata: { arn },
           });
         }
       }
       return resources;
     },
   };
   ```
3. Add the corresponding read permission (`ecs:ListClusters`, `ecs:DescribeClusters`) to your IAM policy and restart the backend—no core engine edits required.

---

## 8. Frontend Command Center, AWS Branding & Learning Center Guide

- **Top Command Bar (`HeaderBar.jsx`):** Prominent **`CloudPulse [AWS] [Predixion AI]`** (`cloudpulse-org`) branding with AWS Squid Ink (`#252F3E`) & AWS Orange (`#FF9900`) pulse-smile emblem, **Account / Environment Scope** switcher, **Region Multi-Select**, **`Ctrl+K` Command Palette**, **`Live • Updated Xs ago`** pulsing SSE badge, **AI FinOps** quick jump, **Demo / Live AWS** toggle, **Refresh**, **Export (CSV/JSON)**, and the **AWS Command Center / AWS Learning Center** navigation strip.
- **Product Portfolio Bento Cards (`ProductPortfolioCards.jsx`):** 4 click-to-focus cards for **`LeadX`** (Indigo), **`Kollect`** (Cyan), **`Voiz`** (Violet), and **`Extras`** (Amber) displaying MTD spend, projected monthly run-rate, % org share, service breakdown badges, and pulsing live running counts. Clicking any card filters the analytics charts and resource table to that product.
- **AWS Learning Center (`AwsLearningCenter.jsx`):**
  - **AWS Reference & Search Library (Always Available):** Live keyword & category search (`Compute & Containers`, `Storage & Databases`, `FinOps & Billing`, `Security & IAM`, `AI & SDK`) across 14 structured AWS guides with key takeaways, FinOps optimization tips, copy-ready AWS CLI snippets, and official AWS Documentation links.
  - **AWS-Only LLM Doubts Chatbot (Strict Env Key + AWS Scope):**
    - Displays a locked `.env` setup banner when no LLM API key exists (zero fake/canned chat answers).
    - Once `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `LLM_API_KEY` is added to `.env` (and verified via **Re-check .env Key**), unlocks multi-turn Markdown/code Q&A strictly scoped to AWS and blocks non-AWS questions with an **AWS-Only Guardrail** notice.
- **KPI Bento Strip & Usage vs. Future Strip:**
  - **Used Till Date (MTD):** Total MTD spend, DoD % change, 14-day sparkline, active billing mode (`Gross Usage` vs `Net After Credits`), and cache TTL status + Force Refresh button.
  - **Forecasted EOM Spend:** Projected month-end bill, monthly budget pacing bar, and remaining-days future estimate (`+$... (Xd left)`).
  - **Active Services & Fleet:** Running vs. total count, active billing service count, and per-plugin resource chips (`EC2`, `S3`, `RDS`, `λ`).
  - **Top Cost Driver:** Highest-spend service, share bar, and estimated active fleet hourly burn rate (`$/hr`).
- **Multi-Graph Analytics Suite:**
  - **Daily / Cumulative / AI Forecast Chart:** Switch between `7D / 14D / MTD` windows, stacked service bars, cumulative area curve, or **AI Forecast** (`Actual MTD` solid orange line + `Projected EOM` dashed cyan trajectory with shaded confidence band), plus **Excl. Credits / Net Total** toggle.
  - **Active Services Breakdown:** Donut chart + ranked interactive horizontal bars for every billing service (expandable to show all 23+ services) with click-to-filter inventory.
  - **Fleet State & Spend Velocity / Anomaly Radar:** Active vs. stopped resource breakdown alongside Weekday vs. Weekend average burn and Z-score spend spike alerts.
- **FinOps Optimization Radar & AI Copilot:** Actionable savings recommendations (Graviton, stopped EBS, non-prod RDS off-hours, untagged resources) paired with interactive Q&A.
- **High-Density Inventory Table & Inspector Drawer:** Filter by Service, State, `High Cost (>$30/mo)`, `Untagged`, or Region; **Group By** (`Flat`, `Service`, `Region`, `Status`); sortable columns; live ticking uptime; hourly/monthly cost intensity bars; slide-over Inspector Drawer (`7D profile`, full tags, **Open in AWS Console**, per-resource SSE logs); and EC2 Start/Stop/Reboot modal (requiring typed ID/name confirmation for live `production`/`prod` instances).

---

## 9. Complete AWS, FinOps & Architecture Terminology Glossary

| Term | Meaning in CloudPulse & AWS FinOps |
| --- | --- |
| **MTD (Month-to-Date)** | Cumulative AWS spend accrued from the 1st of the current UTC month through today. |
| **EOM (End-of-Month Forecast)** | Projected total spend by the last day of the month using AWS Cost Explorer `GetCostForecast` (or linear run-rate fallback when baseline history is insufficient). |
| **DoD / MoM** | Day-over-Day (`latest day vs prior day`) and Month-over-Month (`current month vs prior month`) percentage spend change. |
| **UnblendedCost** | AWS's default cash-basis usage metric reflecting your account's actual billed rate on the day usage occurred (without blended Organization averaging). |
| **Excl. Credits vs. Net Total (`RECORD_TYPE`)** | AWS Cost Explorer classifies credits/free-tier/refunds under `RECORD_TYPE = Credit` or `Refund`. Excluding them reveals **Gross Usage** (actual resource consumption); including them shows **Net Total** (which can appear as `$0.00` or negative like `-$68.35` on credit-covered accounts). |
| **Cost Explorer Cache TTL** | AWS Cost Explorer charges **\$0.01 per paginated API call**. CloudPulse caches responses for `3600s` (1 hour) in memory and `backend/data/cost-cache.json` to prevent throttling and extra charges. |
| **Run-Rate** | Extrapolated monthly or annual spend based on current daily or hourly burn (`hourly × 730 hrs/mo` or `(MTD / daysElapsed) × daysInMonth`). |
| **Z-Score Anomaly** | Statistical deviation metric `(daySpend − mean) / stdDev` used by `aiAdvisor.js` to flag unexpected daily spend spikes. |
| **EC2 - Other** | AWS billing line item bundling EBS volumes, EBS snapshots, NAT Gateways, Elastic IPs, and regional data transfer—often a hidden top cost driver. |
| **AWS Config Recording Scope** | Configuration compliance service billed per configuration item recorded and rule evaluation; recording all global/regional resource types can inflate spend disproportionately in dev/preprod accounts. |
| **Graviton (`t4g`, `c7g`, `m7g`)** | AWS ARM64 processors delivering ~20% lower compute cost / better price-performance vs. x86 (`t3a`, `c6i`, `m6i`) instances. |
| **EBS Retained Storage** | Stopping an EC2 instance halts hourly compute charges, but attached EBS root/data volumes and snapshots continue billing monthly until deleted. |
| **IAM Identity Center (SSO)** | AWS's recommended central authentication issuing short-lived `AWSReservedSSO_*` role credentials via `aws configure sso` / `aws sso login` instead of static IAM access keys. |
| **AWS Control Tower** | Multi-account governance framework; member accounts may need Cost Explorer / Linked Account billing access enabled by the Organizations Management Account. |
| **Default Credential Provider Chain** | `defaultProvider()` resolution order: env vars (skipped if `AWS_PROFILE` is set) → SSO → `~/.aws/credentials` → process → web identity → ECS/EC2 IMDS role. |
| **STS `GetCallerIdentity`** | Zero-permission identity check confirming active AWS Account ID, IAM Principal ARN, and session validity. |
| **SSE (`EventSource`)** | Server-Sent Events—unidirectional HTTP stream (`/api/events`, `/api/stream`) pushing real-time JSON state changes from Express to React without WebSocket overhead. |
| **Tabular Nums (`tabular-nums`)** | Fixed-width numeric glyph alignment in `JetBrains Mono` so ticking counters, IDs, and USD columns never jitter horizontally. |
| **Plugin Adapter Pattern** | Standardized module interface (`{ id, name, supportedActions, listResources, performAction }`) allowing drop-in AWS service support under `backend/plugins/`. |

---

## 10. AWS Cost Analysis (May 1 – Oct 31, 2026) & Live Baseline

The section below captures the historical 6-month billing baseline for **PredixionAI PreProduction Account (`663345616667`)** alongside the verified November 2026 live CloudPulse telemetry.

### 📊 AWS Cost Analysis (May 1 – Oct 31, 2026)

#### 📈 Cost Trend Overview
- **Total Spend:** **~\$2,473** (Gross Unblended excluding Credits/Refunds; monthly breakdown: May–Jun ~\$0.00 → Jul **\$1.80** → Aug **\$236.91** → Sep peak **\$1,437.13** → Oct **\$796.91**).
- **Trajectory:** Near-zero in May–June → ramped up starting July → peaked at **\$1,437** in September (**+507% MoM**) → pulled back to **\$797** in October (**-45% MoM**).

#### 🏆 Top 5 Cost Drivers (May – Oct)
1. **EC2 - Other (~\$675):** Spiked in Sep (\$498), dropped sharply in Oct.
2. **Amazon Bedrock (~\$421):** New in Sep (\$379), reduced in Oct (\$41).
3. **EC2 - Compute (~\$417):** Steady growth, still rising.
4. **AWS Config (~\$203):** Large Sep spike (\$140, 60× vs. Aug \$2.31), improving.
5. **ElastiCache (~\$187):** Stable since Aug.

*(Other notable contributors across May–Oct: **RDS \$160.72** and **ECS \$158.72**. Note: In raw Net Cost Explorer views that include Credits/Refunds, `Data Transfer` shows **-\$68.35** in credit/refund adjustments, masking gross service usage down to `\$1.80` net—which is why CloudPulse defaults to `COST_EXCLUDE_CREDITS=true` with a one-click **Excl. Credits / Net Total** toggle.)*

#### 🔍 Key Findings & Action Items
- **September Spike (\$237 → \$1,437):** Driven mainly by **EC2 - Other (\$498)** (likely NAT Gateway, EBS, or data transfer charges) and a new **Amazon Bedrock (\$380)** workload.
- **October Pullback (\$797):** Overall spend dropped **45%** as EC2 - Other and Bedrock fell. However, **RDS tripled (\$32 → \$113)** and **ELB more than tripled (\$18 → \$59)**.
- **Consistent Upward Momentum:** **EC2 Compute, RDS, ECS, ELB, and CloudWatch** show steady MoM increases and will need rightsizing or optimization.
- **AWS Config (\$203):** Unusually high for governance—likely recording all resource types across all regions. **Action:** Review and narrow Config recording scope.
- **Anomalies:** No formal cost anomalies were flagged by AWS Cost Anomaly Detection during this period—monitors should be configured in Cost Management → Cost Anomaly Detection.

### Live November 2026 Verified Baseline (`ap-south-1`, Account `663345616667`)
- **Active Inventory (31 Resources):** **7 EC2** (`1` running `t3a.medium`, `6` stopped), **4 RDS** (`3` available PostgreSQL, `1` stopped), **4 Lambda** (`nodejs22.x`, `python3.12`, `python3.13`), **16 S3 buckets**.
- **Cost Snapshot (Verified Nov 26, 2026):** **\$616.15** Gross MTD (`Excl. Credits`), **\$1,363.59** Cost Explorer EOM Forecast, **\$0.00** Net Total (after credits), **23 active billing services**, led by **Amazon Bedrock (\$124.14, 20.1% of MTD)**.

---

## 11. Troubleshooting Runbook

| Symptom | Root Cause | Solution |
| --- | --- | --- |
| `'aws' is not recognized` right after `winget install Amazon.AWSCLI` | Open IDE/PowerShell terminals inherit old `PATH`. | Refresh `PATH` (`$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")`) or restart IDE. |
| `AWS_ACCESS_KEY_ID` env vars ignored by SDK | `defaultProvider()` skips `fromEnv` whenever `AWS_PROFILE` is set. | Either use `~/.aws/credentials` under `[AWS_PROFILE]` or comment out `# AWS_PROFILE=` in `.env`. |
| Blank white page or `ERR_CONNECTION_REFUSED` on `127.0.0.1:5173` | Vite without `host: true` binds only IPv6 `[::1]:5173`, or a previous project left a stale Service Worker on `localhost:5173`. | Fixed in `vite.config.js` (`host: true`, proxy `127.0.0.1:4000`) and `index.html` (auto-unregisters stale SW). Use `http://127.0.0.1:5173/`, `http://localhost:4000/`, or `Ctrl+Shift+R`. |
| First `/api/health` request hangs 60s on Windows | Node 22 dual-stack IPv6 lookup timeout against AWS STS/SSO. | Fixed in `backend/server.js` via `dns.setDefaultResultOrder('ipv4first')` + background credential warmup. |
| Cost Explorer shows `$0.00` or `-$68.35` instead of actual spend | Credits/Refunds offset gross usage when `RECORD_TYPE` isn't filtered. | Keep `COST_EXCLUDE_CREDITS=true` (or click **Excl. Credits** in the chart header). |
| `403` / `503` on `/api/costs` | Cost Explorer not activated or Control Tower member account lacks Linked Account access. | Enable Cost Explorer in `us-east-1` Console and enable Linked Account access in the Organizations Management Account. |
| `AWS Learning Center` Chatbot shows **Locked** (`503 LLM_API_KEY_REQUIRED`) | No valid `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, or `LLM_API_KEY` in `.env` (or placeholder string left in). | Paste one real key in root `.env` (no quotes needed) and click **Re-check .env Key** inside the Learning Center UI. |
| Chatbot refuses a question with **AWS-Only Guardrail** | Non-AWS topic or missing AWS context (`learningCenter.js` enforces strict AWS-only scope). | Ask questions referencing AWS services, CLI, IAM, networking, or FinOps costs (or continue inside an active AWS thread). |
| `EADDRINUSE` on port `4000` or `5173` | Previous backend or Vite dev server process is still listening. | Windows: `Get-NetTCPConnection -LocalPort 4000,5173` + `Stop-Process -Id <PID> -Force`; macOS/Linux: `lsof -ti:4000,5173 \| xargs kill -9`. |
| `npm test` fails on Windows sandbox with `EPERM` or network errors | Offline sandbox blocks `npm install` & host network; OneDrive locks `.git/index.lock`. | Run `npm run setup` and `git commit`/`git push` with network/host access; run `npm test` & `npm run build` locally. |

---

## 12. Future Production & Cloud Deployment Guide

CloudPulse is pre-configured for local development (`npm run dev`) and containerized local hosting (`docker compose up`). When promoting CloudPulse to a shared team, staging, or production cloud environment, use this guide for security hardening, proxy/SSE tuning, AWS compute deployment, and multi-account scaling.

### 12.1 Production Readiness Checklist (Security, SSE & State)

> [!CAUTION]
> **Authentication & Mutating Endpoints:** CloudPulse currently ships **without built-in login/RBAC** and exposes mutating endpoints (`POST /api/resources/ec2/:id/action` for `start`/`stop`/`reboot` and `POST /api/mode`). **Never expose port `4000` or `3000` directly to the public internet without an authentication proxy.**

1. **Put Auth in Front of Every Route:**
   - **Recommended on AWS:** Deploy behind an **Application Load Balancer (ALB)** configured with **Amazon Cognito** or **OIDC / IAM Identity Center** authentication inside private VPC subnets.
   - **Zero-Trust / Internal VPN Alternative:** Expose behind **AWS Verified Access**, **Cloudflare Zero Trust Access**, **Tailscale**, or corporate VPN.
   - **Optional Read-Only Hardening:** For view-only FinOps teams, add an environment guard (e.g., `READ_ONLY_MODE=true`) in [`backend/server.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/server.js) that returns `403 Forbidden` on `POST /api/resources/:service/:id/action` and `POST /api/mode`.
2. **Reverse Proxy & Load Balancer Rules for SSE (`/api/events` and `/api/stream`):**
   - [`frontend/nginx.conf`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/frontend/nginx.conf) already sets HTTP/1.1, disables buffering (`proxy_buffering off`, `proxy_cache off`), clears `Connection`, and extends `proxy_read_timeout 86400s` on `location ~ ^/api/(events|stream)$`.
   - On **AWS ALB**, set the Target Group / Listener **Idle Timeout >= `300` seconds** (avoid the default `60s` dropping quiet tabs between keepalives). On **CloudFront**, attach the `CachingDisabled` managed policy to `/api/*`.
3. **Single-Replica vs. Multi-Replica State:**
   - Today, `inventoryCache` (`Map` in [`backend/server.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/server.js)), [`backend/core/costService.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/core/costService.js) disk cache (`backend/data/cost-cache.json`), `mockStore`, and [`backend/core/sseEmitter.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/core/sseEmitter.js) open streams are per-process.
   - **Recommended capacity:** Run **1 active task/replica** (`desiredCount = 1`, zero cost overhead, handles ~100 concurrent FinOps dashboard users cleanly).
   - **If scaling >= 2 replicas:** Enable **ALB Sticky Sessions** for SSE, and move `cost-cache.json` + `sseEmitter.js` broadcasts onto **Amazon ElastiCache (Redis)** pub/sub or DynamoDB.

---

### 12.2 Cloud Deployment Topologies Compared

| Topology | Best For | Auth / TLS | AWS Credentials Method | Infra Complexity |
| --- | --- | --- | --- | --- |
| **1. Single Node Process / AWS App Runner** | Fastest managed deploy; small engineering teams | Custom domain HTTPS + Zero-Trust / Cognito proxy | App Runner Instance IAM Role (`defaultProvider()`) | **Low** (1 container) |
| **2. AWS ECS Fargate + ALB (Docker)** | Production Org FinOps hub inside VPC | ALB ACM TLS + **Cognito / OIDC Auth** | **ECS Task Role** (`iam-policy.json`) | **Medium** (standard AWS) |
| **3. EC2 + Docker Compose + Caddy** | Lowest fixed monthly cost on 1 small VM | Caddy automatic Let's Encrypt HTTPS + VPN | **EC2 Instance Profile** (IMDSv2 Hop Limit = 2) | **Low–Medium** |
| **4. Split Static CDN + API Server** | Edge-cached SPA + private API backend | CloudFront / Vercel Frontend + Private API ALB | ECS Task Role / EC2 Role | **Medium** |

---

### 12.3 Step-by-Step Deployment Blueprints

#### Option A: Single-Container Production Build (Built-In Support)
[`backend/server.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/server.js#L410-L417) automatically serves static files from `frontend/dist` for every non-`/api/*` request whenever `frontend/dist/index.html` exists—no separate Nginx container is required for **AWS App Runner**, single-task ECS, or Node hosts:

```bash
# Build static SPA and start unified production server on :4000
npm run setup
npm run build
DEMO_MODE=false PORT=4000 NODE_ENV=production npm start
```

Minimal unified `Dockerfile.single` (for **AWS App Runner** or single-container **ECS**):
```dockerfile
FROM node:22-alpine AS ui-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-alpine
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY --from=ui-builder /app/frontend/dist /app/frontend/dist
RUN mkdir -p /app/backend/data
ENV NODE_ENV=production PORT=4000 DEMO_MODE=false COST_EXCLUDE_CREDITS=true
EXPOSE 4000
CMD ["node", "server.js"]
```

#### Option B: AWS ECS Fargate + ALB + Task Role (Zero Static Keys)
1. **Create ECR Repositories & Push Images:** Push [`backend/Dockerfile`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/Dockerfile) and [`frontend/Dockerfile`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/frontend/Dockerfile) (or `Dockerfile.single`) to Amazon ECR in your target region (`ap-south-1`).
2. **Create an IAM Task Role:** Attach the permissions from [`iam-policy.json`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/iam-policy.json) to an ECS Task Role (`ecs-tasks.amazonaws.com` trust policy).
3. **Configure Task Environment (No Static Keys):**
   - Set `NODE_ENV=production`, `DEMO_MODE=false`, `AWS_REGION=ap-south-1`, `AWS_REGIONS=ap-south-1,us-east-1,us-west-2,eu-west-1`, `COST_CACHE_TTL_SECONDS=3600`, `COST_EXCLUDE_CREDITS=true`.
   - **Important:** Leave `AWS_PROFILE`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` **unset**. [`backend/core/awsCredentials.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/core/awsCredentials.js) uses `defaultProvider()`, which automatically reads temporary rotating credentials from the ECS container metadata endpoint (`AWS_CONTAINER_CREDENTIALS_RELATIVE_URI`).
4. **Configure ALB Health Check & Timeouts:** Point ALB HTTPS (`:443` + ACM certificate + Cognito authentication rule) to the `frontend` container port `80` (which proxies `/api/*` via Nginx to `127.0.0.1:4000` in `awsvpc` mode—note: adjust `nginx.conf` upstream from `backend:4000` to `127.0.0.1:4000` when co-located in one ECS task, or use `Dockerfile.single` on port `4000`). Set ALB idle timeout `>= 300s` and health check path `/api/health`.

#### Option C: EC2 + Docker Compose + IAM Instance Profile
[`docker-compose.yml`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/docker-compose.yml) already wires healthchecks, persistent `cost_cache_data:/app/data`, and Nginx SSE proxy rules (`http://<EC2>:3000` -> `backend:4000`):
```bash
# On Amazon Linux 2023 / Ubuntu EC2 with Docker + Compose + attached IAM Instance Role:
git clone <repo-url> cloudpulse && cd cloudpulse
cp .env.example .env
# Edit .env: set DEMO_MODE=false, AWS_REGION=ap-south-1, AWS_REGIONS=..., leave AWS_PROFILE empty
docker compose up -d --build
```
> [!IMPORTANT]
> **Docker Bridge + IMDSv2 Gotcha on EC2:** AWS defaults EC2 IMDSv2 hop limit to `1`, which blocks containers on Docker bridge networks from reading the EC2 Instance Role. Allow hop limit `2` on the EC2 host (`aws ec2 modify-instance-metadata-options --instance-id <i-...> --http-put-response-hop-limit 2 --http-tokens required`), and front port `3000` with **Caddy/ALB TLS + Authentication**.

#### Option D: Split Frontend & API Domains
If hosting static `frontend/dist` separately (S3+CloudFront, Vercel, Netlify) while running Express on ECS/App Runner:
1. Build frontend with `VITE_API_BASE_URL=https://api.cloudpulse.internal` (already wired in `frontend/src/hooks/useCloudPulseStream.js` & API calls).
2. Restrict CORS in [`backend/server.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/server.js) from `cors()` to `cors({ origin: ['https://cloudpulse.internal'] })`.

---

### 12.4 Enabling Live LLM Copilot in Production (`aiAdvisor.js`)

By default (`LLM_ENABLED=false`), the AI FinOps Copilot runs the zero-cost statistical engine in [`backend/core/aiAdvisor.js`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/backend/core/aiAdvisor.js) (linear forecast projection, sqrt confidence band, rolling z-score anomaly detection, Graviton/idle-EBS/tag rules).

| Mode (`LLM_PROVIDER`) | Required Env Vars | Current Implementation Status | Production Guidance |
| --- | --- | --- | --- |
| `builtin` (default) | `LLM_ENABLED=false` | Active & zero-cost (`predictive-statistical-engine`) | Ideal baseline; deterministic, 0 token spend. |
| `openai` | `LLM_ENABLED=true`, `OPENAI_API_KEY`, `OPENAI_MODEL` (default `gpt-4o-mini`) | **Implemented** via `fetch` (`12s` timeout + fallback) | Inject `OPENAI_API_KEY` via AWS Secrets Manager; add Express rate limiting on `/api/ai/ask`. |
| `anthropic` | `LLM_ENABLED=true`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (`claude-3-5-sonnet-latest`) | **Implemented** via `fetch` (`12s` timeout + fallback) | Inject `ANTHROPIC_API_KEY` via Secrets Manager; add rate limit. |
| `bedrock` | `LLM_ENABLED=true`, `LLM_PROVIDER=bedrock`, `BEDROCK_MODEL_ID` | **Status reported** (`getLlmAdapterStatus()`); falls back to `builtin` until `@aws-sdk/client-bedrock-runtime` is wired | Install `@aws-sdk/client-bedrock-runtime` and call `ConverseCommand` in `queryOptionalExternalLlm()` to keep telemetry inside AWS with IAM Role auth. |

> [!WARNING]
> **FinOps Guardrail for LLM Cost:** Since **Amazon Bedrock (\$124.14 MTD)** is already Account `663345616667`'s #1 live cost driver, always attach IP/user rate limiting and a monthly AWS Budget alert before enabling external/Bedrock LLM inference for multi-user dashboards.

---

### 12.5 Scaling Roadmap: Multi-Account Organizations & CI/CD

1. **Multi-Account AWS Organizations Monitoring (`STS AssumeRole`):**
   - Deploy a cross-account IAM Role (e.g., `CloudPulseCrossAccountRole`) in each member account trusting CloudPulse's hub Task/Instance Role and carrying `iam-policy.json` permissions.
   - Add an account registry (`ACCOUNTS_JSON` / `GET /api/accounts`) in the backend, call `@aws-sdk/client-sts` `AssumeRoleCommand` per `?accountId=...`, pass scoped credentials to `ec2`/`s3`/`rds`/`lambda` adapters, and query Cost Explorer on the Management/Payer account with `Filter: { Dimensions: { Key: 'LINKED_ACCOUNT', Values: [accountId] } }`.
   - Connect the frontend **Account Switcher** in [`HeaderBar.jsx`](file:///c:/Users/arpan/OneDrive/Desktop/Predixion%20AI%20Resource%20Manager/frontend/src/components/HeaderBar.jsx) so switching accounts re-queries `/api/resources` and `/api/costs`.
2. **CI/CD Automation Blueprint (GitHub Actions -> AWS):**
   - On push to `main`: `npm --prefix backend ci` -> `npm test` (`backend/tests/backend.test.js`) -> `npm --prefix frontend ci && npm run build` -> authenticate to AWS via GitHub OIDC (`aws-actions/configure-aws-credentials`) -> build & push ECR Docker image -> update ECS service / App Runner deployment.
3. **Production Observability & Audit Logging:**
   - Emit structured JSON audit logs (actor identity, action, instance ID, region, timestamp) on every EC2 `start`/`stop`/`reboot` call to stdout -> CloudWatch Logs, and add a CloudWatch Alarm on `/api/health` non-`200` responses.

---

## 13. Prompt Library ("Prompt to Do Anything")

### A. IDE / AI Coding Agent Onboarding Prompt (Run, Debug, or Extend Locally)
Paste this into **Antigravity, Cursor, Claude Code, or Copilot** when opening this repo on a new machine:
```text
Read DOCUMENTATION.md and inspect package.json, backend/server.js, backend/core/, backend/plugins/, and frontend/src/App.jsx.
Help me get CloudPulse running locally on this machine without bottlenecks:
1. Check Node.js (v18+/v22+), resolve free ports (4000 & 5173), install dependencies (`npm run setup`), and create `.env` from `.env.example` if missing.
2. Check if I want Demo Mode (`DEMO_MODE=true`) or Live AWS Mode (`DEMO_MODE=false` with local AWS SSO/credentials—never hardcode keys, and remember AWS_PROFILE skips AWS_ACCESS_KEY_ID env vars).
3. Ask if I want to unlock the AWS Learning Center Chatbot by setting `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY` in `.env`.
4. Run `npm test` and `npm run build`, then start `npm run dev` and verify `http://127.0.0.1:5173/`, `http://127.0.0.1:4000/api/health`, Command Center, and AWS Learning Center work with zero errors.
```

### B. IDE Prompt to Add a New AWS Service Plugin (e.g., ECS, ElastiCache, or Bedrock)
```text
Using the plugin adapter contract in backend/core/pluginRegistry.js and existing adapters in backend/plugins/ec2.js and backend/plugins/rds.js:
1. Create a new modular plugin at backend/plugins/<SERVICE>.js using AWS SDK v3 (`@aws-sdk/client-<service>`), supporting both Demo Mode (`mockStore`) and Live AWS multi-region discovery with tag normalization (`normalizeTags`).
2. Add simulated demo resources for <SERVICE> in backend/core/demoData.js and pricing estimates in backend/core/pricingEstimator.js.
3. Update SERVICE_META in frontend/src/components/ResourceTable.jsx and buildAwsConsoleUrl in frontend/src/components/ResourceDrawer.jsx so the new service renders with icons, filters, and AWS Console deep links.
4. Update iam-policy.json with only the minimum read-only IAM actions required, add unit tests in backend/tests/backend.test.js, and verify with `npm test && npm run build`.
```

### C. AWS Console Assistant Prompt — New Account Discovery & `.env` Generator
Paste this into **Amazon Q / AWS Console Assistant** when onboarding any new AWS account:
```text
You are helping me configure and verify my AWS account to connect CloudPulse, a local Node.js AWS SDK v3 Resource, FinOps & Learning Center (no hardcoded keys).
Please inspect my AWS environment and return:
1. Identity & Credential Chain: Run `sts:GetCallerIdentity` to confirm Account ID, Principal ARN, and auth method (SSO / IAM Role / User). Suggest the matching `AWS_PROFILE` name.
2. Active Regions: Run `ec2:DescribeRegions` and scan EC2, RDS, Lambda, and S3 to return a comma-separated `AWS_REGIONS=...` list of non-empty regions and primary `AWS_REGION=...`.
3. Least-Privilege IAM Check: Verify `sts:GetCallerIdentity`, `ec2:DescribeInstances`, `ec2:DescribeRegions`, `ec2:StartInstances`, `ec2:StopInstances`, `ec2:RebootInstances`, `s3:ListAllMyBuckets`, `s3:GetBucketLocation`, `s3:GetBucketTagging`, `rds:DescribeDBInstances`, `rds:ListTagsForResource`, `lambda:ListFunctions`, `lambda:ListTags`, `ce:GetCostAndUsage`, `ce:GetCostForecast`.
4. Cost Explorer Readiness (`us-east-1`): Note whether Cost Explorer is active and whether Linked Account billing access is enabled if this is an Organizations member account.
5. Output a ready-to-paste `.env` block (`DEMO_MODE=false`, `AWS_REGION`, `AWS_REGIONS`, `AWS_PROFILE`, `COST_CACHE_TTL_SECONDS=3600`, `COST_EXCLUDE_CREDITS=true`).
```

### D. AWS Assistant Prompt — Deep-Dive Cost & Governance Investigation
```text
Analyze my AWS account's costs for the last 6 months and current MTD using `ce:GetCostAndUsage` (excluding `RECORD_TYPE` `Credit` and `Refund`) and `ce:GetAnomalies`:
1. Drill into `EC2 - Other` by `USAGE_TYPE` to separate NAT Gateway processing/hours, EBS volumes/snapshots, and Data Transfer.
2. Break down `Amazon Bedrock` and `RDS` spend by region and usage type to explain recent MoM jumps.
3. Audit `AWS Config` configuration recorders and active rules (`config:DescribeConfigurationRecorders`, `config:DescribeConfigRules`) and recommend how to narrow scope to cut governance spend.
4. Identify stopped EC2 instances still retaining unattached/large EBS volumes and running x86 (`t3a`/`c6i`) instances eligible for Graviton (`t4g`/`c7g`) migration.
```

### E. CloudPulse AI FinOps Copilot Prompts (Built Into Dashboard)
Use these directly inside the **CloudPulse AI FinOps Copilot** panel (`#ai-copilot`):
- `Predict my end-of-month bill & future risks`
- `Find idle resources & monthly savings`
- `Detect spend anomalies this month`
- `Audit untagged AWS resources`
- `Summarize my top cost drivers and daily burn pattern`

### F. IDE Prompt — Containerize & Deploy CloudPulse to Production AWS (ECS / App Runner)
```text
Read DOCUMENTATION.md Section 12, backend/server.js, backend/core/awsCredentials.js, frontend/nginx.conf, docker-compose.yml, and iam-policy.json.
Help me prepare and deploy CloudPulse to AWS production:
1. Create a unified multi-stage production Dockerfile (`Dockerfile.single`) that builds `frontend/dist` and serves it through `backend/server.js` on port 4000, OR adapt `frontend/nginx.conf` for ECS `awsvpc` (`127.0.0.1:4000`) keeping SSE buffering disabled on `/api/events` and `/api/stream`.
2. Generate Infrastructure-as-Code (Terraform or AWS CDK) for: VPC private subnets + ALB with HTTPS (ACM) and Cognito/OIDC authentication + ALB Idle Timeout >= 300s + ECS Fargate service (desired_count = 1) using an ECS Task IAM Role scoped strictly to `iam-policy.json` (zero static AWS keys, `AWS_PROFILE` unset).
3. Add a `.github/workflows/deploy.yml` CI/CD pipeline running `npm test && npm run build`, Docker push to ECR via GitHub OIDC, and ECS rolling deploy.
4. Optionally add `READ_ONLY_MODE=true` protection and rate limiting on `/api/ai/ask`, then verify `npm test && npm run build` pass cleanly.
```
