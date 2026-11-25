#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  AWS Interactive Resource & Cost Manager - One-Command Setup"
echo "============================================================"

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  echo "[setup] Created .env from .env.example (DEMO_MODE=true by default)"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "[error] Node.js 18+ is required. Please install Node.js and try again."
  exit 1
fi

echo "[setup] Installing root, backend, and frontend dependencies..."
npm run setup

echo "[setup] Starting Backend (http://localhost:4000) and Frontend (http://localhost:5173)..."
npm run dev
