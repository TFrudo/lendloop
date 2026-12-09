#!/usr/bin/env bash
# Runs every time the codespace starts.
set -uo pipefail

# Start n8n + Mailpit (once docker-compose.yml exists).
if [ -f docker-compose.yml ]; then
  docker compose up -d
fi

# Convex cloud must reach the n8n webhook, so port 5678 is public.
# The HMAC signature check (not the port) keeps strangers out.
if [ -n "${CODESPACE_NAME:-}" ]; then
  gh codespace ports visibility 5678:public -c "$CODESPACE_NAME" \
    || echo "Could not make port 5678 public. Ports tab → right-click 5678 → Port visibility → Public."
fi
