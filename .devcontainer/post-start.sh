#!/usr/bin/env bash
# Runs every time the codespace starts.
set -uo pipefail

# Start n8n + Mailpit (once docker-compose.yml exists).
if [ -f docker-compose.yml ]; then
  docker compose up -d
fi

# Convex cloud must reach the n8n webhook, so port 5678 must be public; the HMAC signature
# check (not the port) keeps strangers out. BUT a fresh n8n shows an owner-setup page that
# anyone could claim, so 5678 only goes public once the n8n owner exists. Until then it stays
# private (only the signed-in GitHub user can open it) and we print what to do.
n8n_owner_exists() {
  # /rest/settings → data.userManagement.showSetupOnFirstLoad is false once the owner exists.
  curl -s --max-time 5 http://localhost:5678/rest/settings 2>/dev/null | node -e '
    let s = ""; process.stdin.on("data", (c) => (s += c)).on("end", () => {
      try { const um = JSON.parse(s).data.userManagement; process.exit(um.showSetupOnFirstLoad === false ? 0 : 1); }
      catch { process.exit(2); } // n8n not ready yet
    });'
}

if [ -n "${CODESPACE_NAME:-}" ] && [ -f docker-compose.yml ]; then
  n8n_url="https://${CODESPACE_NAME}-5678.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}/"
  public_cmd="gh codespace ports visibility 5678:public -c ${CODESPACE_NAME}"
  owner=2
  # First start runs ~1 min of n8n DB migrations; wait up to 3 min for the settings endpoint.
  for _ in $(seq 1 60); do
    n8n_owner_exists; owner=$?
    [ "$owner" -ne 2 ] && break
    sleep 3
  done
  if [ "$owner" -eq 0 ]; then
    $public_cmd || echo "Could not make port 5678 public. Ports tab → right-click 5678 → Port visibility → Public."
  else
    gh codespace ports visibility 5678:private -c "$CODESPACE_NAME" > /dev/null 2>&1 || true
    echo "Port 5678 stays private: create the n8n owner at ${n8n_url} first, then run: ${public_cmd}"
  fi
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
