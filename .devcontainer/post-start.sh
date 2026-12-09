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

# Restart the Next.js dev server after a codespace stop/start (it does not come back by itself).
# Only once setup is done (.env.local has the Convex URL + Clerk key) and nothing listens on 3000 yet.
# setsid + nohup: keep it running after this script exits. Log: /tmp/next-dev.log
if [ -f package.json ] && grep -q '^NEXT_PUBLIC_CONVEX_URL=.' .env.local 2>/dev/null \
  && grep -q '^NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=.' .env.local 2>/dev/null \
  && ! curl -s -o /dev/null --max-time 2 http://localhost:3000; then
  setsid nohup npm run dev > /tmp/next-dev.log 2>&1 < /dev/null &
  echo "Started Next.js dev server in the background (log: /tmp/next-dev.log)"
fi
