# Spike notes (Phase 2)

Findings from proving the risky parts before the real build. No secret values in this file.

| # | Check | Result | Notes |
|---|---|---|---|
| 2.1 | Container basics | PASS | Node v24.22.3; Docker 29.10.1 (docker-in-docker, Debian 12 bookworm); Compose v2.40.3; image `typescript-node:24-bookworm` confirmed in devcontainer.json |
| 2.2 | docker-compose: n8n 2.50.8 + Mailpit v1.34.1 | PASS | `docker compose up -d` OK; n8n `--version` 2.50.8; `/healthz` 200 early, but DB migrations take ~1 min more before "Editor is now accessible"; `/rest/settings` showSetupOnFirstLoad=true; Mailpit :8025 200. `.env` (git-ignored, 600) holds N8N_PUBLIC_URL + generated N8N_ENCRYPTION_KEY. Mailpit SMTP 1025 not published (internal network only) |
| ⚠ | Port 5678 visibility before owner exists | FINDING | `post-start.sh` already makes 5678 public on every start → n8n owner-setup page is reachable by anyone with the URL until the owner is created. Set to private for the owner setup; 2.3 makes it public again. For reviewers: README must say "create the n8n owner first" or setup should keep 5678 private until then |
| 2.3 | Port 5678 public | PASS | `gh codespace ports visibility 5678:public -c $CODESPACE_NAME` works (no manual Ports-tab click needed); cookieless curl to public /healthz = 200. Mac logged-out: 5678 200, 3000 + 8025 302 (stay private) |
| 2.4 | Convex → n8n | PASS | `npx convex run spike:pingN8n` (Convex cloud internalAction) → POST `https://<codespace>-5678.app.github.dev/webhook/ping` = 200; n8n execution recorded (workflow spikePing0000001, mode webhook, success). Used the production `/webhook/` path on an active workflow instead of `/webhook-test/` (needs the editor open) |
| 2.5 | n8n → Convex | PASS | HTTP Request GET `{{$env.CONVEX_SITE_URL}}/ping` → 200 `{"pong":true}`. `CONVEX_SITE_URL` = `.convex.site` (from `NEXT_PUBLIC_CONVEX_SITE_URL` in `.env.local`, written by `npx convex dev`) |
| 2.6 | Code node `require('crypto')` + `$env` | PASS | Needs `NODE_FUNCTION_ALLOW_BUILTIN=crypto` + `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` on the n8n container; works with the default internal task runner, no extra runner env. Code-node HMAC of "hello" equals a local Node HMAC with the same secret. No fallback (§8 R2) needed |
| 2.7 | Raw Body HMAC equality | PASS | Webhook option `rawBody: true` puts the exact bytes in binary property `data`; read with `await this.helpers.getBinaryDataBuffer(0, 'data')` (`item.binary.data.data` is not reliable: binary may be stored on disk). Convex Web Crypto signature == n8n `createHmac` over `<ts>\nPOST\n/webhook/spike-hmac\n<raw>` incl. non-ASCII body ("Säge — café"); `crypto.timingSafeEqual` valid=true; tampered body → valid=false. No fallback (§8 R3) needed. Headers arrive lower-cased (`x-lendloop-signature`) |
| 2.8 | Import with fixed id + activation | PASS (with caveat) | `n8n import:workflow --separate --input=<dir>` keeps the JSON `id` (16-char ids like `spikePing0000001`). Import always **deactivates**; `--activeState=fromJson` is refused outside queue/multi-main mode. Activation = `n8n publish:workflow --id=<id>` (2.x replacement for `update:workflow --active`); on a running n8n it applies after a few seconds, on a stopped n8n at next start → Phase 9 `n8n-import` one-shot can import + publish before `n8n` starts. `import:workflow` assigns to the owner automatically |
| ⚠ | `n8n execute` CLI next to a running n8n | NOTE | Fails with "Task Broker's port 5679 is already in use"; use `docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=<id>` (handy for running Flow 2 headless in tests) |
| ⚠ | n8n log: "Origin header does NOT match the expected origin" | NOTE | Origin `https://localhost:5678` vs expected codespace host: someone opened the editor via a localhost port-forward (e.g. `gh codespace ports forward` on the Mac). Use the `https://<codespace>-5678.app.github.dev/` URL for the editor, or the live-push UI may misbehave |
| ⚠ | `npx convex env set NAME value` | NOTE | value is a CLI argument (briefly visible in `ps` inside the codespace). Acceptable in a single-user codespace; setup.mjs must never echo it |
| 2.10 | Persistence over restart | PASS | Real `gh codespace stop` → start (Mac): same 3 URLs; 5678 still public, 3000 + 8025 still private (302 logged out); n8n kept all 3 spike workflows + owner (showSetupOnFirstLoad=false). Bind-mount fallback not needed. Caveat: the Next dev server does not restart by itself. Earlier `docker compose down && up -d`: 3 workflows still there, owner kept (showSetupOnFirstLoad=false), both active webhooks answer 200 without re-publishing. Docker root `/var/lib/docker` is on the same persistent disk as `/workspaces` (/dev/loop4) → the `n8n-data` named volume should survive codespace stop/start (not a rebuild). If the real stop/start loses data → fallback: bind mount `./.n8n-data` (already git-ignored) |
| 2.9 | Clerk on the Codespaces address → Convex identity | PASS | Mac browser, signed in on `https://<codespace>-3000.app.github.dev/spike`: `convex authenticated: true`; `spike:whoami` returns the Clerk issuer (`…clerk.accounts.dev`) + a `user_…` subject. No extra Clerk allowed-origins / redirect config needed for the Codespaces URL (dev instance) |

## Carry into the real build
- Webhook: `rawBody: true` + `getBinaryDataBuffer(0,'data')`; headers lower-case; signed path for production webhooks is `/webhook/<path>`.
- n8n env: `NODE_FUNCTION_ALLOW_BUILTIN=crypto`, `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, secrets + `CONVEX_SITE_URL` passed via compose env.
- Activation: import, then `n8n publish:workflow --id=<id>` for each flow (Phase 9 `n8n-import` service).
- n8n needs ~1 min of DB migrations on first start; `/healthz` is 200 before the editor is ready → wait for "Editor is now accessible" (or retry) in scripts.
- Port 5678: keep private until the n8n owner exists (or tell reviewers to create the owner first).
- **Phase-3 setup item:** after a codespace stop/start, Docker (n8n + Mailpit) comes back via `post-start.sh`, but the Next dev server does not — it must be started again with `npm run dev` (and `npx convex dev` if functions change). Decide in Phase 3/9 whether `post-start.sh` starts it or the README says so.
- Spike branch: keep `spike` (2579c14 and this results commit) until Phase 3 has folded these findings into the real code; delete it then. Phase 2 is not merged to `main`.

## Phase 6 findings
- While n8n is stopped, the Codespaces tunnel answers **401** (sometimes 502) for the public 5678 URL. A 4xx is therefore not proof that n8n rejected the event. n8n's "Respond to Webhook" nodes add `X-LendLoop-Receiver: n8n`; Convex treats a 4xx as permanent only with that header, otherwise retries.
- `n8n import:credentials` accepts plain `data` and stores it encrypted with `N8N_ENCRYPTION_KEY`.
- No CLI command deletes workflows in 2.50.8; the spike workflows were removed from SQLite with n8n stopped (backup first, foreign keys on).

## Phase 8 findings (n8n 2.50.8)

- n8n never calls the error workflow for **manual** runs (editor "Execute workflow"). It does for `cli` runs, but `n8n execute` starts the error workflow in its own process and exits when the main workflow ends, which cuts the error workflow off (left as "running", later "crashed"). To test Flow 3, trigger the failing workflow from the main instance (a scheduled run; for the test a temporary one-shot cron copy was imported and then replaced by the original).
- With `executionOrder: v1`, branches run one after another; a Wait node in the first branch pauses the whole execution, so the admin email is chained **first** in Flow 3.
- A Wait over 65 s is saved to the database and resumes after an n8n restart, re-signing with the secret n8n has *then*. That's why the write-back refused during a wrong-secret break still lands once the secret is fixed.
- Flow 3 signs its write-back with the same n8n → Convex secret, so with a wrong secret Convex refuses it (correct); the admin email and the n8n execution list are the immediate signals.
- Mailpit's default database is temporary and deleted on exit; it now uses a named volume so stopping it (SMTP outage test) keeps the inbox.

## Phase 9 findings (n8n 2.50.8)

- n8n's production webhooks work **without** an owner (a fresh instance with only the placeholder owner ran Flow 1 and answered 401 + receiver header). The owner only matters for the editor login, and for our M1 port gate.
- Headless owner: `N8N_INSTANCE_OWNER_MANAGED_BY_ENV=true` + `N8N_INSTANCE_OWNER_EMAIL` + `N8N_INSTANCE_OWNER_PASSWORD_HASH` (bcrypt, `$2a$10$…`). n8n applies it on **every** start (overwrites the existing owner), logs "Owner was set up successfully".
- Docker Compose expands `$` inside `.env` values; a bcrypt hash must be single-quoted there.
- `n8n-import` runs on every `docker compose up`: import deactivates, `publish:workflow` reactivates (on a running n8n within seconds). Editor changes are overwritten unless saved with `npm run n8n:export` first.
- `npx convex env set NAME` (no value) reads the value from stdin, so secrets never appear on a command line.
