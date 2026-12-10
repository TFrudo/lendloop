#!/usr/bin/env bash
# Runs once when the codespace is created.
set -euo pipefail

# Pull the n8n and Mailpit images while npm ci runs, so `npm run setup` starts faster.
# Best effort: setup pulls anything missing.
pull_images() {
  docker info >/dev/null 2>&1 || return 0
  grep -E '^\s*image:' docker-compose.yml | awk '{print $2}' | sort -u \
    | xargs -r -n1 docker pull -q >/dev/null 2>&1 || true
}
pull_images &

if [ -f package.json ]; then
  npm ci
fi
wait
