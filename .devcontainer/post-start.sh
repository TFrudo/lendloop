#!/usr/bin/env bash
# Runs every time the codespace starts.
set -uo pipefail

# Start n8n + Mailpit (once docker-compose.yml exists).
if [ -f docker-compose.yml ]; then
  docker compose up -d
fi

# Port 5678 public once the n8n owner exists, and the Next.js dev server (shared with npm run setup).
bash .devcontainer/open-n8n-and-app.sh
