# AWS Interactive Resource & Cost Manager

A plug-and-play full-stack cloud resource inventory, lifecycle control, and FinOps cost analytics platform built with **Node.js (Express + AWS SDK v3)** and **React (Vite + Tailwind CSS + Recharts)**.

## Quick Start (3 Steps)

### Option A: Local Node.js
```bash
cp .env.example .env
npm run setup
npm run dev
```
Open **http://localhost:5173** in your browser. (`DEMO_MODE=true` is enabled by default so you can explore immediately, or flip to Live AWS Mode directly in the UI header or by setting `DEMO_MODE=false`.)

### Option B: One-Command Setup Script
```bash
chmod +x setup.sh && ./setup.sh
```

### Option C: Docker Compose
```bash
cp .env.example .env
docker compose up --build
```
Open **http://localhost:3000** in your browser.

## Connecting Your Live AWS Account
No hardcoded keys required. The backend uses the official AWS SDK v3 `defaultProvider()` credential chain:
1. Environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`)
2. Shared config/credentials (`~/.aws/credentials` and `~/.aws/config`, optionally with `AWS_PROFILE`)
3. EC2 / ECS / EKS IAM Instance Roles

Attach the least-privilege policy in [`iam-policy.json`](./iam-policy.json) to your IAM user or role.

## Extending with New Service Plugins
Drop a new `.js` file into `backend/plugins/` exporting `{ id, name, category, supportedActions, listResources, performAction }` — the plugin registry discovers and mounts it automatically on startup.
