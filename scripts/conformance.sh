#!/usr/bin/env bash
# Starts the integration against a local fake Clicks and runs the conformance checks.
# Uses the public sample integration key from @clickscloud/integration-sdk/testing: for local runs and CI only.
set -euo pipefail
cd "$(dirname "$0")/.."

APP_PORT="${APP_PORT:-31800}"
FAKE_PORT="${FAKE_PORT:-31900}"

[ -d dist ] || pnpm build

export PORT="$APP_PORT"
export PUBLIC_URL="http://127.0.0.1:$APP_PORT"
export APP_URL="http://127.0.0.1:$APP_PORT"
export CLICKS_ENVIRONMENT=dev
export CLICKS_API_URL="http://127.0.0.1:$FAKE_PORT"
export ALLOW_INSECURE=true
export USAGE_PUSH_INTERVAL_MINUTES=0
export DATA_KEY="$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))")"
export APP_KEY_ID="$(node -p "require('@clickscloud/integration-sdk/testing').SAMPLE_INTEGRATION_KEY.kid")"
export APP_SIGNING_KEY="$(node -p "require('@clickscloud/integration-sdk/testing').SAMPLE_INTEGRATION_KEY.privateKeyPem")"
# Postgres instead of memory when DATABASE_URL is set in the environment.

node dist/main.js > /tmp/clicks-integration-template.log 2>&1 &
APP_PID=$!
trap 'kill $APP_PID 2>/dev/null || true' EXIT

pnpm exec clicks-integration-test \
  --base-url "http://127.0.0.1:$APP_PORT" --allow-http \
  --fake-clicks --fake-clicks-port "$FAKE_PORT" \
  --usage-trigger /clicks/usage/push "$@"
