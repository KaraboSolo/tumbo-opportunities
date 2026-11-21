#!/usr/bin/env bash
# Runs the crawler locally with secrets read from supabase/functions/.env (never printed).
#   ./run-local.sh --source nyda --force
set -euo pipefail
cd "$(dirname "$0")"
ENV_FILE=../supabase/functions/.env
get() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- | tr -d '\r'; }

export SUPABASE_FUNCTIONS_URL="${SUPABASE_FUNCTIONS_URL:-https://liyxwmvlnfixaqjgssbq.supabase.co/functions/v1}"
export CRAWLER_SECRET="$(get CRAWLER_SECRET)"
export GEMINI_API_KEY="$(get GEMINI_API_KEY)"
export GEMINI_MODEL_PARSE="$(get GEMINI_MODEL_PARSE)"
export CRAWLER_USER_AGENT="$(get CRAWLER_USER_AGENT)"
export RESPECT_ROBOTS="${RESPECT_ROBOTS:-false}"
export PLAYWRIGHT_CHANNEL="${PLAYWRIGHT_CHANNEL:-msedge}"

npx tsc -p .
node dist/crawl.js --trigger manual "$@"
