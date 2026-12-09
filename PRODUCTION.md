# LendLoop in production

What changes to run this for real. The demo keeps everything in one codespace; production splits it, hardens it and watches it.

## Platform
- **Convex:** production deployment (`npx convex deploy`), separate from dev; env set per environment.
- **Clerk:** production instance with its own keys and domain; session-token claims (email, given_name) required, and `users.store` rejects a token without an email (today it saves an empty one).
- **n8n:** Postgres instead of SQLite, queue mode with workers, behind an HTTPS reverse proxy on a stable host (no Codespaces tunnel), daily backups of the database and `N8N_ENCRYPTION_KEY`.
- **Email:** a real provider (e.g. Postmark or SES) with SPF/DKIM/DMARC, sending with its idempotency key (the event id) so a retried send can't email twice.

## Secrets
- A secret manager (not `.env` files), with rotation. Support 2 active HMAC keys at once, chosen by a key-id header, so a key can be rotated without downtime.
- n8n owner and admin accounts with SSO/MFA instead of an env-managed password.

## Reliability and monitoring
- Log streaming and alerts: Convex log streams; n8n error workflow → Slack/pager instead of an email to Mailpit.
- Treat every 4xx from n8n (except 408/429) as permanent; the "not from n8n → retry" rule exists only because of the Codespaces tunnel.
- Overdue reminders: a claim step in Convex (mark the loan "reminding" for today before the email) so two overlapping runs can't both send.
- Flow 1 should acknowledge after the email is sent, or report failed sends back, so a failed email after the `202` can be retried from Admin.
- A daily cron (or a client-passed date) so "overdue" and "on loan" labels change at midnight UTC without waiting for the next write.

## Abuse and scale
- Rate limiting on requests, and a cap on open requests per user.
- Paginate every list (today: N+1 lookups capped at 200–500 rows).

## Data protection
- Retention: purge personal data from returned loans after N days; keep n8n execution data short (`EXECUTIONS_DATA_MAX_AGE`, or don't save successful runs). Today n8n's history keeps the recipient's first name and email.
- Vendor DPAs (and BAAs for healthcare), EU region for Convex, Clerk, n8n and email.

## Quality
- Browser end-to-end tests (Playwright) for the main flows, in CI.
- Accessibility audit (keyboard, screen reader, contrast).

## Known limits (from reviews)
- **L3:** no per-user cap on open requests → rate limit (above).
- **L4:** an empty email is saved if the Clerk token lacks the claim → reject it (above).
- **R3:** a 4xx without the n8n header is retried, on purpose (Codespaces tunnel 401) → treat it as permanent on a stable host.
- **R4b:** two overlapping Flow 2 runs can both email → claim step.
- **R5:** an email failing after n8n's `202` leaves the row "delivered", so Admin can't retry it (it still shows in n8n, the alert email and Admin → Automation) → acknowledge after sending.
- **Labels at midnight** and **no pagination** → see above.
