[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/TFrudo/lendloop)

# LendLoop

**Borrow what you need. Lend what you don't.** A small tool-lending app for neighbours: list a tool, request one for some dates, approve or decline, mark it returned. n8n sends the emails and the daily overdue reminders.

## What it is

![LendLoop: browse tools, request a loan, see automation activity](docs/screenshot.png)

- **Public page:** the name, the tagline, and the tools available today (name and category only) with a sign-in button.
- **Signed in:** list your tools, browse everything with its availability (filter by category), request a tool for a date range, approve or decline requests for your tools, mark loans returned. Three views: **My listings**, **My requests**, **Incoming**. Each loan shows its latest automation activity, e.g. "Reminder sent 2 days ago".
- **Admin:** remove any listing, see all loans, mark a lender **Trusted Lender**, and see failed automations with a **Retry** button.
- **Automation (n8n):** an email for every request and status change, a daily overdue reminder, and an error workflow that alerts the admin. Everything is HMAC-signed in both directions and safe to retry.

Stack: Next.js 16 (App Router) · Clerk · Convex · n8n 2.50 (Docker) · Mailpit · TypeScript · Tailwind + shadcn/ui.

## Quick start (GitHub Codespaces, about 15 minutes)

You need a free GitHub account, a free [Clerk](https://clerk.com) account and a free [Convex](https://convex.dev) account. Nothing is installed on your computer, and all email stays in a fake inbox.

1. **Clerk app.** Create an application in the Clerk dashboard. Under **Integrations → Convex**, activate the integration and copy the **Frontend API URL**. Under **API keys**, copy the **Publishable key** and the **Secret key**.
2. **Clerk session token.** Under **Configure → Sessions → Customize session token**, the Claims box already holds `"aud": "convex"` (added by the Convex integration). **Select all in the Claims box, paste this full object, then Save** (adding lines one at a time may not save). Convex needs the email (admin grant, notifications) and the first name, and Clerk's token doesn't carry them by default.
   ```json
   {
     "aud": "convex",
     "email": "{{user.primary_email_address}}",
     "given_name": "{{user.first_name}}"
   }
   ```
3. **Open the codespace.** Click the badge at the top. Codespaces asks for `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` and `CLERK_FRONTEND_API_URL`: paste the three values from step 1. The codespace builds itself and runs `npm ci` (about 5 minutes).
4. **Convex backend.** In the terminal, run `npx convex dev`. Pick **Login or create an account**, open the login link it prints (or let it open the browser) and click **Confirm**. Then **create a new project** (any name, any region) and answer **No** to "Set up Convex AI files?". Leave it running: it pushes the backend and watches for changes. The first push ends in a red error that `CLERK_FRONTEND_API_URL` is not set. That is expected: step 5 sets it, and `convex dev` then pushes again by itself ("Convex functions ready!").
5. **Setup.** Open a **new** terminal (Codespaces secrets load only in a new, login terminal) and run `npm run setup`. It generates all secrets into `.env` (mode 600, never printed), sets the Convex env, starts n8n and Mailpit with the 3 workflows imported and active, makes port 5678 (n8n) public so Convex can reach the webhook (3000 and 8025 stay private), and starts the app (`npm run dev`) in the background.
6. **Demo data.** Run `npm run seed`. It adds 3 demo users (Alice, Bob, Carol; `@example.test` emails), 8 tools, a pending request, an active loan and an overdue loan. It's safe to run again.
7. **Use the app.** Open the **Ports** tab → port **3000** → sign in with Clerk. Request one of Alice's tools, and the notification lands in **Mailpit** (port **8025**) within seconds.
8. **Become admin (optional).** Run `npx convex run admin:grant '{"email":"<the email you signed in with>"}'`, then reload. The **Admin** link appears.
9. **Overdue reminders.** Run `npm run n8n:password` to see the n8n login (`owner@example.test`) on your screen. Open port **5678**, open **Overdue reminders**, click **Execute workflow**. One reminder per overdue loan lands in Mailpit; a second run the same day sends nothing.

If something doesn't work, see [Troubleshooting](#troubleshooting).

## Working in the codespace

- **All email goes to Mailpit** (port 8025, private to you). The SMTP credential points only at `mailpit:1025`, and demo users use the reserved `example.test` domain. No real mail leaves the codespace.
- **n8n login:** `npm run n8n:password` shows the email and password from `.env`. The owner is created headlessly from `.env` (`N8N_INSTANCE_OWNER_*`), so there's no setup page anyone could claim. n8n re-applies it on every start, so a password changed in the editor doesn't stick.
- **Editing workflows:** the files in `n8n/workflows/` are the source of truth. Every `docker compose up` (including each codespace start) re-imports them, so **changes made in the n8n editor are overwritten on restart unless you export them first** with `npm run n8n:export`. The export keeps the fixed workflow ids and refuses to finish if it finds a 64-hex (secret-shaped) string.
- **After a codespace stop/start,** `.devcontainer/post-start.sh` runs by itself: it brings n8n and Mailpit back, makes port 5678 public again (once the n8n owner exists), and starts the dev server on port 3000 (log: `/tmp/next-dev.log`). Run `bash .devcontainer/post-start.sh` by hand if a port or the app didn't come back. Restart `npx convex dev` only if you change Convex code.
- **Codespaces secrets** (the 3 Clerk values) are only present in a new, login terminal. If `npm run setup` says a value is missing, open a new terminal.
- **Admin is granted only from the CLI** (`npx convex run admin:grant …`); there is no UI path to become admin.

## Run on your own machine

> **Status: not yet tested end to end.** The Codespaces path above is the tested one.

You need Node 24 (`.nvmrc`) and Docker. Convex cloud can't reach `localhost:5678`, so run the Convex backend locally too:

1. `npm ci`
2. Export the 3 Clerk values in your shell (`export NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=…` and so on), and do steps 1–2 of the Quick start.
3. `npx convex dev --configure new --dev-deployment local` (leave it running). The local backend serves HTTP actions on port 3211.
4. `npm run setup`. Outside Codespaces it uses `http://localhost:5678/` for n8n and `http://host.docker.internal:3211` for Convex as seen from the n8n container.
5. `npm run seed`, `npm run dev`, then open http://localhost:3000, Mailpit at http://localhost:8025 and n8n at http://localhost:5678.

## Environment variables

| Name | Lives in | Set by | Secret |
|---|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Codespaces secret → `npm run setup` | no |
| `CLERK_SECRET_KEY` | `.env.local` | Codespaces secret → `npm run setup` | **yes** |
| `CLERK_FRONTEND_API_URL` | Convex env | Codespaces secret → `npm run setup` | no |
| `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local` | `npx convex dev` | no |
| `N8N_WEBHOOK_URL` | Convex env | `npm run setup` (`https://<your-codespace>-5678.app.github.dev/webhook/lendloop/loan-events`) | no |
| `HMAC_SECRET_CONVEX_TO_N8N` | Convex env + `.env` | generated by `npm run setup` (64 hex) | **yes** |
| `HMAC_SECRET_N8N_TO_CONVEX` | Convex env + `.env` | generated by `npm run setup` (64 hex) | **yes** |
| `N8N_ENCRYPTION_KEY` | `.env` | generated by `npm run setup` (encrypts n8n credentials) | **yes** |
| `N8N_OWNER_EMAIL`, `N8N_OWNER_PASSWORD`, `N8N_INSTANCE_OWNER_PASSWORD_HASH` | `.env` | generated by `npm run setup` (n8n login; bcrypt hash) | **yes** (password) |
| `CONVEX_SITE_URL` | `.env` | `npm run setup` (`https://<deployment>.convex.site`) | no |
| `N8N_PUBLIC_URL` | `.env` | `npm run setup` (`https://<your-codespace>-5678.app.github.dev/`) | no |
| `ADMIN_ALERT_EMAIL` | `.env` | `npm run setup` (`admin@example.test`, lands in Mailpit) | no |

`.env` and `.env.local` are git-ignored and mode 600. `.env.example` and `.env.local.example` show the shape with placeholders only. `npm run setup` is safe to run again: it keeps existing secrets (a new `N8N_ENCRYPTION_KEY` would make n8n's stored credentials unreadable), refreshes the derived URLs, and passes Convex secrets through stdin, so they never appear on a command line or in output.

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>Next.js App Router"] -- "Clerk sign-in (JWT)" --> C
  C -- "live queries" --> B
  subgraph C["Convex (cloud dev deployment)"]
    F["queries / mutations<br/>all permission rules"]
    O["outbox + scheduler<br/>retries with backoff"]
    H["HTTP actions<br/>GET /n8n/overdue-loans<br/>POST /n8n/automation-events"]
  end
  O -- "signed POST (HMAC)" --> N
  subgraph N["n8n :5678 (Docker, port public)"]
    F1["Flow 1: loan events → email"]
    F2["Flow 2: daily overdue reminders"]
    F3["Flow 3: error handler"]
  end
  F2 -- "signed GET" --> H
  F1 -- "signed write-back" --> H
  F2 -- "signed write-back" --> H
  F3 -- "signed write-back" --> H
  N -- "SMTP" --> M["Mailpit :8025<br/>fake inbox"]
```

| Area | Choice | Why | Rejected |
|---|---|---|---|
| Where it runs | GitHub Codespaces with `.devcontainer/` | One-click working demo; nothing to install | Docker Desktop on the laptop |
| Convex in dev | Convex cloud dev deployment (free) | The browser reaches it directly; the same as a real setup | Local backend in the codespace (extra public ports and origins) |
| n8n reachability | Port 5678 public; Convex calls `https://<your-codespace>-5678.app.github.dev/webhook/…` | Convex cloud must reach n8n; the signature check keeps strangers out | Tunnel tools (extra accounts and parts) |
| Auth | Clerk + Convex official integration | Standard, documented path | Custom JWT handling |
| Roles | `users.role` in Convex; admin granted only via a CLI internal mutation | The server owns roles; no UI path to escalate | Clerk metadata (truth split across 2 systems) |
| Permission checks | `convex-helpers` wrappers: `publicQuery`, `userQuery`, `userMutation`, `adminQuery`, `adminMutation` | Auth can't be forgotten; one file to audit | Checks copied into each function |
| Data contracts | `args` validator on every function, `returns` on every public one | Output can't leak extra fields | Trusting the code to pick fields |
| Convex → n8n | Outbox table + scheduler + backoff retries | The event is saved in the same transaction as the status change, so it's never lost; retries are visible | Calling the webhook directly from the mutation |
| Notifications | n8n Send Email → Mailpit | Real emails, no cost, no real addresses | A real email provider |
| n8n storage | SQLite in a Docker volume | Enough for a demo | Postgres (see PRODUCTION.md) |
| UI | Tailwind v4 + shadcn/ui | Clean, minimal, fast | A custom component library |
| Tests | Vitest + `convex-test` on the rules and the integration contract | Tests the graded part, runs in seconds | A browser E2E suite (see PRODUCTION.md) |

## Roles and rules

Every rule is enforced in a Convex function. The UI only hides buttons.

| Action | Who | From → to | Server checks | Email to |
|---|---|---|---|---|
| Request | signed-in user, not the owner | — → pending | tool exists and isn't removed; start ≥ today (UTC); end ≥ start; at most 14 days; no overlap with an approved loan; no own overlapping pending request | owner |
| Cancel | borrower | pending → cancelled | is the borrower | owner |
| Approve | tool owner | pending → approved | is the owner; no overlap with approved loans; **auto-declines** overlapping pending requests | borrower (+ each auto-declined borrower) |
| Decline | tool owner | pending → declined | is the owner | borrower |
| Mark returned | tool owner | approved → returned | is the owner | borrower |
| Delete listing | owner or admin | soft delete | no approved, unreturned loan; pending requests → declined | each declined borrower |

- **Overdue** = approved and the end date is before today (UTC).
- **Availability** = `Available` · `On loan until <date>` · `Booked from <date>`.
- **Admin** removes any listing (soft delete with `removedBy`), sees all loans, toggles Trusted Lender, and retries failed automations.
- Convex mutations are serializable transactions, so two approvals can't double-book the same dates.

## Automation

**Signing (both directions).** Each direction has its own secret (`HMAC_SECRET_CONVEX_TO_N8N`, `HMAC_SECRET_N8N_TO_CONVEX`). Headers: `X-LendLoop-Timestamp` (unix seconds) and `X-LendLoop-Signature: sha256=<hex>`, over `<timestamp>\n<METHOD>\n<path+query>\n<raw body>`. The receiver rejects a timestamp more than 300 s off, compares in constant time, and answers `401`. Convex verifies with Web Crypto (`convex/lib/hmac.ts`); n8n Code nodes use Node `crypto` with `$env` secrets, so the workflow JSON holds only `{{$env.…}}` expressions, never values.

**Flow 1: Loan events → notify** (`n8n/workflows/loan-events.json`)
- A loan mutation writes an **outbox** row in the same transaction, and a scheduled action signs and POSTs only what the email needs: first name, email, tool name, dates, the other party's first name.
- n8n verifies the signature, answers `202`, drops duplicates by `eventId` (so a retry after a lost ack never sends a second email), sends the email (3 tries), and writes back `notify:<eventId>`.
- **Retries:** 408/429/5xx/network errors retry after 10 s, 30 s, 2 min, 10 min and 30 min (6 attempts in all), then the row is `failed`. A 4xx from n8n itself fails at once. A 4xx without n8n's `X-LendLoop-Receiver` header is retried, because the Codespaces tunnel answers 401 while n8n is down. A bad webhook URL or a deleted loan fails at once, and a cron fails any row stuck pending for more than 10 minutes past its due time, so nothing stays pending silently.

**Flow 2: Overdue reminders** (`n8n/workflows/overdue-reminders.json`)
- Daily at 08:00 UTC, plus **Execute workflow** for demos. It sends a signed `GET /n8n/overdue-loans` (at most 200 loans, excluding loans already reminded today).
- It handles **one loan at a time**: email → signed write-back `overdue:<loanId>:<date>` → next loan. A second run the same day sends nothing.
- If one email fails (3 tries), the error output records `failed` ("email failed") for that loan and the run continues. A failure gets its own key, so it never blocks a later successful reminder.

**Flow 3: Error handler** (`n8n/workflows/error-handler.json`), the error workflow of Flows 1 and 2
- It first emails the admin (`ADMIN_ALERT_EMAIL`, in Mailpit) with the workflow, execution, failed node and message (email addresses masked, at most 200 characters).
- Then it writes back a `workflow_error` event (`error:<executionId>`). If Convex refuses it (for example, a wrong secret), it waits 3 minutes (saved in n8n's database, so it survives a restart) and tries once more with the current secret.
- n8n calls the error workflow for scheduled and webhook runs, but not for **manual** editor runs (and `n8n execute` from the CLI exits before it finishes). To see Flow 3, let a scheduled or webhook run fail.

**Idempotency.** `POST /n8n/automation-events` is keyed on `idempotencyKey`. The same key again returns `200 {"result":"duplicate"}` and writes nothing, a new key returns `201`, a bad body `400`, and a bad signature `401`.

**Where failures show:** (1) the n8n executions list, (2) **Admin → Automation** (failed deliveries with **Retry**, and failed workflow runs), (3) the admin alert email in Mailpit.

## Security and data minimization

1. Every Convex function has argument validators; every public one has a return validator.
2. Auth, ownership and role checks happen in Convex wrappers (`convex/lib/auth.ts`); hiding things in the UI is cosmetic only.
3. The admin role can only be granted from the CLI.
4. The public list returns `name` + `category` only (enforced by the return validator).
5. Users see each other's **first name only**; emails never reach another user's browser (the admin users list has no emails either).
6. n8n receives only the recipient's first name + email, the tool name and the dates. No ids of people, no descriptions, no history.
7. The automation log in Convex stores ids and statuses, no personal data (`detail` ≤ 200 characters; the error workflow masks emails).
8. HMAC both ways, a separate secret per direction, a 5-minute replay window, constant-time compare.
9. The n8n endpoints in Convex are HTTP actions that verify the signature first and then call **internal** functions only.
10. Secrets live only in env vars and n8n's encrypted credential store: `.env*` are git-ignored (mode 600), Convex secrets are set via stdin, workflows read `$env`, and nothing secret is ever printed. The committed SMTP credential holds only `mailpit:1025`.
11. Port 5678 is the only public port. The n8n owner exists from the first start (no claimable setup page), and `npm run setup` / `post-start.sh` keep 5678 private until it does.
12. Soft delete with `removedBy` gives an audit trail for admin removals.
13. Clerk handles passwords, MFA and sessions; the app stores no credentials.
14. **Retention:** n8n's execution history keeps each run's data, including the recipient's **first name and email** (and the tool name and dates). That's fine for a demo; in production, limit it with `EXECUTIONS_DATA_PRUNE` / `EXECUTIONS_DATA_MAX_AGE`, or don't save successful runs (`saveDataSuccessExecution: none`). See PRODUCTION.md.

## Testing

```bash
npm test            # 90 tests (Vitest + convex-test), about 4 s
npm run typecheck   # app + convex
npm run lint
```

The tests cover the graded rules, not the pixels:
- **Permissions:** signed-out and other-user access refused; every public admin function refuses non-admins.
- **Loan rules:** dates, the 14-day limit, overlap, auto-decline, owner-only actions, cancel by the borrower only.
- **Public data:** the public list returns name and category only.
- **Outbox:** the signed body verifies, plus the retry, backoff, permanent-failure and sweep paths.
- **Endpoints:** HMAC (valid, wrong secret, tampered body, old timestamp); the HTTP endpoints (401 on a bad signature, idempotent write-back, overdue list excludes loans reminded today); the seed is idempotent.

The n8n flows were proven by hand: one email per approval, no duplicate on a retried event, the n8n-down → retry → delivered path, a wrong secret → admin alert + error event, and SMTP down → per-loan `failed` write-backs.

## What I deliberately didn't build

- No microservices, no extra database, no Redis or queues, no Kubernetes. Convex and n8n already provide storage, scheduling and retries.
- No custom design system: shadcn/ui components as they are.
- No browser end-to-end test suite; the rules are tested at the API level.
- No live hosting. n8n runs in Docker inside the codespace; production hosting is in [PRODUCTION.md](PRODUCTION.md).
- No real email provider. Mailpit shows exactly what would be sent.

## Troubleshooting

- **`npm run setup`: "… is not set in this terminal"** → open a new terminal (Codespaces secrets load in a login shell). If the value is still missing, add it under GitHub → Settings → Codespaces → Secrets for this repository.
- **`npm run setup`: "n8n data was made with another N8N_ENCRYPTION_KEY"** → `.env` was replaced while the n8n volume stayed. Run `docker compose down -v`, then `npm run setup` (this wipes n8n's run history and the Mailpit inbox).
- **No email after a request** → check that port 5678 is public (Ports tab; `bash .devcontainer/post-start.sh` fixes it). Failed deliveries show on **Admin → Automation** with **Retry**; deliveries retry for about 45 minutes before they're marked failed.
- **Your name shows as "Neighbour", or the admin grant can't find your email** → the Clerk session-token claims (Quick start step 2) are missing. Add them, then sign out and in again.
- **n8n log says "Origin header does NOT match"** → open the editor via `https://<your-codespace>-5678.app.github.dev/`, not a localhost forward.
