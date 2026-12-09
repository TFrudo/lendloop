#!/usr/bin/env node
// One-command local setup. Safe to run again: it never overwrites a value that is already set,
// and it never prints secret values.
//
// Phase 1 version: Clerk values → .env.local, CLERK_FRONTEND_API_URL → Convex env.
// (HMAC secrets, n8n URLs and the Docker `.env` are added in Phase 9.)

import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const ENV_LOCAL = ".env.local";

/** Parse KEY=VALUE lines (ignores comments and blank lines). */
function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** Append KEY=VALUE for every key that is missing or empty in the file. Returns the keys written. */
function addMissing(path, values) {
  const current = readEnvFile(path);
  const written = [];
  let text = existsSync(path) ? readFileSync(path, "utf8") : "";
  for (const [key, value] of Object.entries(values)) {
    if (!value) continue;
    if (current[key]) continue; // never overwrite
    if (key in current) {
      text = text.replace(new RegExp(`^\\s*${key}\\s*=.*$`, "m"), `${key}=${value}`);
    } else {
      if (text && !text.endsWith("\n")) text += "\n";
      text += `${key}=${value}\n`;
    }
    written.push(key);
  }
  writeFileSync(path, text);
  chmodSync(path, 0o600); // holds secrets: owner read/write only
  return written;
}

function requireEnv(name) {
  if (!process.env[name]) {
    console.error(`✗ ${name} is not set. In Codespaces add it as a Codespaces secret; locally export it first.`);
    process.exit(1);
  }
  return process.env[name];
}

// 1. Clerk keys → .env.local (Next.js reads them from there)
const clerk = {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: requireEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
  CLERK_SECRET_KEY: requireEnv("CLERK_SECRET_KEY"),
};
const written = addMissing(ENV_LOCAL, clerk);
console.log(written.length ? `✓ ${ENV_LOCAL}: added ${written.join(", ")}` : `✓ ${ENV_LOCAL}: Clerk keys already set`);

// 2. Clerk issuer → Convex env (used by convex/auth.config.ts)
const frontendApiUrl = requireEnv("CLERK_FRONTEND_API_URL");
if (!readEnvFile(ENV_LOCAL).CONVEX_DEPLOYMENT) {
  console.error("✗ No Convex deployment yet. Run `npx convex dev` once first, then `npm run setup` again.");
  process.exit(1);
}
const res = spawnSync("npx", ["convex", "env", "set", "CLERK_FRONTEND_API_URL", frontendApiUrl], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (res.status !== 0) {
  console.error("✗ npx convex env set CLERK_FRONTEND_API_URL failed");
  process.exit(1);
}
console.log("✓ Convex env: CLERK_FRONTEND_API_URL set");
