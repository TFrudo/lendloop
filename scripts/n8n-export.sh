#!/usr/bin/env bash
# Save workflows edited in the n8n editor back into the repo (n8n/workflows/*.json).
# The repo JSON is what `docker compose up` imports, so run this before restarting n8n
# if you changed a workflow in the editor.
#
# Usage: npm run n8n:export
# Writes only workflow JSON: no credentials, no execution data, no static data.
# Secrets never appear: workflows read them as {{$env.…}} expressions.
set -euo pipefail
cd "$(dirname "$0")/.."

out=$(mktemp -d)
trap 'rm -rf "$out"; docker compose exec -T n8n rm -rf /tmp/lendloop-export >/dev/null 2>&1 || true' EXIT

docker compose exec -T n8n n8n export:workflow --all --separate --output=/tmp/lendloop-export/ >/dev/null
docker compose cp n8n:/tmp/lendloop-export/. "$out" >/dev/null 2>&1

node - "$out" <<'EOF'
const fs = require("node:fs");
const path = require("node:path");
const dir = process.argv[2];
// Fixed ids (PLAN.md §2.9) → readable file names.
const FILES = {
  lendloopLoanEvt1: "loan-events.json",
  lendloopOverdue1: "overdue-reminders.json",
  lendloopErrHndl1: "error-handler.json",
};
// Keep only what import needs; drop ids/timestamps of this n8n instance, sharing and static data.
const KEEP = ["id", "name", "active", "nodes", "connections", "settings", "pinData", "tags"];
let written = 0;
for (const f of fs.readdirSync(dir)) {
  const wf = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  const name = FILES[wf.id];
  if (!name) {
    console.log(`skipped ${wf.id} (${wf.name}): not a LendLoop workflow`);
    continue;
  }
  const clean = Object.fromEntries(KEEP.map((k) => [k, wf[k]]));
  clean.active = false; // activation is done by n8n-import (publish), not by the JSON
  clean.pinData = {};
  clean.tags = [];
  fs.writeFileSync(path.join("n8n/workflows", name), JSON.stringify(clean, null, 2) + "\n");
  console.log(`n8n/workflows/${name} ← ${wf.name}`);
  written++;
}
if (written !== Object.keys(FILES).length) {
  console.error(`expected ${Object.keys(FILES).length} LendLoop workflows, exported ${written}`);
  process.exit(1);
}
EOF

# Safety net: no 64-hex strings (secret-shaped values) in the exported files.
if grep -rqE "[0-9a-f]{64}" n8n/; then
  echo "✗ n8n/ contains a 64-hex string; check before committing" >&2
  exit 1
fi
echo "✓ exported; no secret-shaped values in n8n/"
