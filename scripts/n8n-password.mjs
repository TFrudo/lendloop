#!/usr/bin/env node
// Show the n8n editor login on YOUR screen (from .env, written by `npm run setup`).
// Run it yourself in the terminal; don't paste the output anywhere.
import { existsSync, readFileSync } from "node:fs";

const env = {};
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^'(.*)'$/, "$1");
  }
}
if (!env.N8N_OWNER_PASSWORD) {
  console.error("✗ No n8n owner password in .env yet. Run `npm run setup` first.");
  process.exit(1);
}
console.log(`n8n login  email: ${env.N8N_OWNER_EMAIL || "owner@example.test"}  password: ${env.N8N_OWNER_PASSWORD}`);
