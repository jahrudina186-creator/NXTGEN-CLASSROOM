#!/bin/bash
set -e
cd "$(dirname "$0")/backend"
if [ ! -f .env ]; then cp .env.example .env; echo 'Created backend/.env. Please set ADMIN_PASSWORD before starting.'; fi
python3 -m venv .venv 2>/dev/null || true
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
HOST=$(grep '^HOST=' .env | cut -d= -f2-); PORT=$(grep '^PORT=' .env | cut -d= -f2-)
HOST=${HOST:-0.0.0.0}; PORT=${PORT:-8000}
python -m uvicorn app.main:app --host "$HOST" --port "$PORT" --reload
