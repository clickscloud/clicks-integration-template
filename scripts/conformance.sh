#!/usr/bin/env bash
# Starts the built integration against a local fake Clicks and runs every conformance check.
# Signs usage with the public sample key from @clickscloud/integration-sdk/testing: local runs and CI only.
set -euo pipefail
cd "$(dirname "$0")/.."

APP_PORT="${APP_PORT:-31800}"
FAKE_PORT="${FAKE_PORT:-31900}"
LOG_FILE="$(mktemp -t clicks-integration-template.XXXXXX.log)"

[ -d dist ] || bun run build

export PORT="$APP_PORT"
export PUBLIC_URL="http://127.0.0.1:$APP_PORT"
export APP_URL="http://127.0.0.1:$APP_PORT"
export CLICKS_ENVIRONMENT=dev
export CLICKS_API_URL="http://127.0.0.1:$FAKE_PORT"
export ALLOW_INSECURE=true
export USAGE_PUSH_INTERVAL_MINUTES=0
export DATA_KEY="$(bun -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))")"
export APP_KEY_ID="$(bun -e "process.stdout.write(require('@clickscloud/integration-sdk/testing').testKeys.integration.keyId)")"
export APP_SIGNING_KEY="$(bun -e "process.stdout.write(require('@clickscloud/integration-sdk/testing').testKeys.integration.privateKeyPem)")"

bun dist/main.js > "$LOG_FILE" 2>&1 &
APP_PID=$!
trap 'kill $APP_PID 2>/dev/null || true; echo "integration log: $LOG_FILE" >&2' EXIT

bunx clicks-integration-test \
  --base-url "http://127.0.0.1:$APP_PORT" --allow-http \
  --fake-clicks --fake-clicks-port "$FAKE_PORT" \
  --usage-trigger /clicks/usage/push "$@"
