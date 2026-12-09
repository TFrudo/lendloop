#!/usr/bin/env bash
# Runs once when the codespace is created.
set -euo pipefail

if [ -f package.json ]; then
  npm ci
fi
