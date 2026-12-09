#!/usr/bin/env node
// One-command setup (PLAN.md §2.12):  npm run setup
//
//   1. Clerk keys (Codespaces secrets / exported env vars) → .env.local
//   2. Secrets → .env (Docker): HMAC_SECRET_CONVEX_TO_N8N, HMAC_SECRET_N8N_TO_CONVEX,
//      N8N_ENCRYPTION_KEY, generated here (32 random bytes, hex). Existing values are KEPT:
//      a new N8N_ENCRYPTION_KEY would make n8n's stored credentials unreadable.
//      Also the n8n owner (headless, n8n's N8N_INSTANCE_OWNER_* env): a random password plus
//      its bcrypt hash, generated only if missing. Read the password locally with
//      `npm run n8n:password`; this script never prints it.
//   3. URLs → .env: Codespaces addresses from CODESPACE_NAME, otherwise localhost (laptop mode).
//      These are derived, not secret, and are refreshed if they changed.
//   4. Convex env: CLERK_FRONTEND_API_URL, N8N_WEBHOOK_URL and both HMAC secrets
//      (values piped through stdin: never on a command line, never printed).
//   5. docker compose up -d (applies the new .env to n8n).
//   6. Codespaces: port 5678 public once the n8n owner exists; start the dev server (shared script
//      .devcontainer/open-n8n-and-app.sh, also run by post-start.sh on every codespace start).
//
// Safe to run again. Never prints a secret value. .env and .env.local are mode 600.
// Flag --files-only: write .env.local and .env, skip Convex and Docker.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";

const N8N_IMAGE = "docker.n8n.io/n8nio/n8n:2.50.8"; // same as docker-compose.yml

const ENV_LOCAL = ".env.local";
const ENV_DOCKER = ".env";
const filesOnly = process.argv.includes("--files-only");
const SECRETS = ["HMAC_SECRET_CONVEX_TO_N8N", "HMAC_SECRET_N8N_TO_CONVEX", "N8N_ENCRYPTION_KEY"];
const OWNER_KEYS = ["N8N_OWNER_PASSWORD", "N8N_INSTANCE_OWNER_PASSWORD_HASH"];
const OWNER_EMAIL = "owner@example.test"; // reserved test domain
const WEBHOOK_PATH = "webhook/lendloop/loan-events";

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

/** Parse KEY=VALUE lines (ignores comments and blank lines). */
function readEnvFile(path) {
  if (!existsSync(path)) return {};
  const out = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^'(.*)'$/, "$1"); // single quotes: literal value
  }
  return out;
}

/**
 * Write values into an env file. `keep` keys are only filled when missing or empty;
 * other keys are replaced when different. Returns { added, changed } key names (never values).
 */
function writeEnv(path, values, keep) {
  const current = readEnvFile(path);
  let text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const added = [];
  const changed = [];
  for (const [key, value] of Object.entries(values)) {
    if (!value) continue;
    const has = Boolean(current[key]);
    if (has && (keep.has(key) || current[key] === value)) continue;
    // Docker Compose expands $ in .env values; single quotes keep e.g. a bcrypt hash literal.
    const line = value.includes("$") ? `${key}='${value}'` : `${key}=${value}`;
    if (key in current) {
      text = text.replace(new RegExp(`^\\s*${key}\\s*=.*$`, "m"), () => line);
    } else {
      if (text && !text.endsWith("\n")) text += "\n";
      text += `${line}\n`;
    }
    (has ? changed : added).push(key);
  }
  writeFileSync(path, text, { mode: 0o600 });
  chmodSync(path, 0o600); // also tightens a file that already existed
  return { added, changed };
}

function report(path, { added, changed }) {
  if (!added.length && !changed.length) return console.log(`✓ ${path}: up to date`);
  if (added.length) console.log(`✓ ${path}: added ${added.join(", ")}`);
  if (changed.length) console.log(`✓ ${path}: updated ${changed.join(", ")}`);
}

/**
 * bcrypt hash of the n8n owner password, made with bcryptjs inside the n8n image (no extra
 * dependency here). The password goes in through stdin, never on a command line.
 */
function bcryptHash(password) {
  const res = spawnSync(
    "docker",
    ["run", "--rm", "-i", "--entrypoint", "node", "-w", "/usr/local/lib/node_modules/n8n", N8N_IMAGE, "-e",
      "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>process.stdout.write(require('bcryptjs').hashSync(s,10)))"],
    { input: password, encoding: "utf8" },
  );
  const hash = (res.stdout ?? "").trim();
  if (res.status !== 0 || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(hash)) {
    fail("could not hash the n8n owner password (is Docker running?)");
  }
  return hash;
}

function requireEnv(name) {
  if (process.env[name]) return process.env[name];
  if (process.env.CODESPACES === "true") {
    // Codespaces secrets are loaded by a login shell; some terminals/tools don't start one.
    fail(
      `${name} is not set in this terminal. Open a new terminal (Codespaces secrets load in a login shell) and run \`npm run setup\` again. ` +
        `Still missing? Add it under GitHub → Settings → Codespaces → Secrets for this repository, then rebuild or restart the codespace.`,
    );
  }
  fail(`${name} is not set. Export it in this shell first (see .env.example / README), then run \`npm run setup\` again.`);
}

// 1. Clerk keys → .env.local (Next.js reads them from there)
report(
  ENV_LOCAL,
  writeEnv(
    ENV_LOCAL,
    {
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: requireEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
      CLERK_SECRET_KEY: requireEnv("CLERK_SECRET_KEY"),
    },
    new Set(["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY"]),
  ),
);
const frontendApiUrl = requireEnv("CLERK_FRONTEND_API_URL");

const local = readEnvFile(ENV_LOCAL);
if (!local.CONVEX_DEPLOYMENT && !filesOnly) {
  fail("No Convex deployment yet. Run `npx convex dev` once first (it writes .env.local), then `npm run setup` again.");
}

// 2 + 3. Secrets and URLs → .env
const codespace = process.env.CODESPACE_NAME;
const forwardDomain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || "app.github.dev";
const n8nPublicUrl = codespace ? `https://${codespace}-5678.${forwardDomain}/` : "http://localhost:5678/";
// Laptop mode: Convex runs locally (npx convex dev --local); n8n in Docker reaches it on the host.
const convexSiteUrl = codespace ? local.NEXT_PUBLIC_CONVEX_SITE_URL : "http://host.docker.internal:3211";
if (!convexSiteUrl && !filesOnly) fail("NEXT_PUBLIC_CONVEX_SITE_URL missing in .env.local. Run `npx convex dev` once first.");

const existing = readEnvFile(ENV_DOCKER);
const generated = Object.fromEntries(
  SECRETS.map((k) => [k, existing[k] || randomBytes(32).toString("hex")]), // keep what exists
);
// n8n owner: both values or neither (a hash without its password would lock the reviewer out).
let owner = {};
if (!existing.N8N_OWNER_PASSWORD || !existing.N8N_INSTANCE_OWNER_PASSWORD_HASH) {
  const password = randomBytes(18).toString("base64url"); // 24 chars
  owner = { N8N_OWNER_PASSWORD: password, N8N_INSTANCE_OWNER_PASSWORD_HASH: bcryptHash(password) };
}
report(
  ENV_DOCKER,
  writeEnv(
    ENV_DOCKER,
    {
      CONVEX_SITE_URL: convexSiteUrl,
      N8N_PUBLIC_URL: n8nPublicUrl,
      ADMIN_ALERT_EMAIL: "admin@example.test", // reserved test domain: lands in Mailpit only
      N8N_OWNER_EMAIL: OWNER_EMAIL,
      ...generated,
    },
    new Set([...SECRETS, "ADMIN_ALERT_EMAIL", "N8N_OWNER_EMAIL"]),
  ),
);
if (owner.N8N_OWNER_PASSWORD) {
  // Replace both together (a fresh pair), so password and hash always match.
  report(ENV_DOCKER, writeEnv(ENV_DOCKER, owner, new Set()));
}
console.log(`  mode: ${codespace ? `Codespaces (${codespace})` : "laptop (localhost)"} · n8n: ${n8nPublicUrl}`);

if (filesOnly) {
  console.log("✓ --files-only: skipped Convex env and Docker");
  process.exit(0);
}

// 4. Convex env. The value goes through stdin; output is not shown (it could echo the value).
const env = readEnvFile(ENV_DOCKER);
const secretValues = [...SECRETS, ...OWNER_KEYS].map((k) => env[k]).filter(Boolean);
const scrub = (s) => secretValues.reduce((acc, v) => acc.split(v).join("<secret>"), s);

function convexEnvSet(name, value) {
  const res = spawnSync("npx", ["convex", "env", "set", name], { input: value, encoding: "utf8" });
  if (res.status !== 0) {
    console.error(scrub(`${res.stdout ?? ""}${res.stderr ?? ""}`).trim());
    fail(`npx convex env set ${name} failed`);
  }
  console.log(`✓ Convex env: ${name} set`);
}

convexEnvSet("CLERK_FRONTEND_API_URL", frontendApiUrl);
convexEnvSet("N8N_WEBHOOK_URL", `${n8nPublicUrl}${WEBHOOK_PATH}`);
convexEnvSet("HMAC_SECRET_CONVEX_TO_N8N", env.HMAC_SECRET_CONVEX_TO_N8N);
convexEnvSet("HMAC_SECRET_N8N_TO_CONVEX", env.HMAC_SECRET_N8N_TO_CONVEX);

// 5. Docker: (re)create n8n with the new .env; n8n-import loads the workflows first.
const docker = spawnSync("docker", ["compose", "up", "-d"], { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" });
if (docker.status !== 0) {
  // n8n-import fails first if the n8n data volume was encrypted with another N8N_ENCRYPTION_KEY
  // (e.g. .env was deleted but the volume kept). Its log says so; never print the log itself.
  const importLog = spawnSync("docker", ["compose", "logs", "--no-color", "n8n-import"], { encoding: "utf8" });
  if (/Mismatching encryption keys/i.test(`${importLog.stdout ?? ""}${importLog.stderr ?? ""}`)) {
    fail("n8n data was made with another N8N_ENCRYPTION_KEY (was .env replaced?): run `docker compose down -v`, then `npm run setup` again.");
  }
  console.error(scrub(docker.stderr ?? "").trim());
  fail("docker compose up -d failed (is Docker running? see `docker compose logs`)");
}
console.log("✓ Docker: n8n + Mailpit up (workflows imported and active)");

// 6. Same as on every codespace start: port 5678 public once the n8n owner exists (fallback
//    command printed if gh fails), and the dev server on 3000 if it isn't running yet.
//    Its output holds URLs and commands only, no secrets.
const ports = spawnSync("bash", [".devcontainer/open-n8n-and-app.sh"], { stdio: "inherit" });
if (ports.status !== 0) console.error("! Could not run .devcontainer/open-n8n-and-app.sh; run it by hand.");
console.log(`  n8n login: ${OWNER_EMAIL} · password: npm run n8n:password (shown only on your screen)`);
console.log("Next: npm run seed (demo data), then open port 3000 (Ports tab). App log: /tmp/next-dev.log");
