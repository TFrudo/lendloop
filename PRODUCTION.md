# LendLoop in production

Phase 10 fills in the rest of this file.

## Known limits (from reviews)

- **L3 – no cap on open requests:** a user can open any number of loan requests and flood an owner. Fix: limit pending requests per user and add rate limiting.
- **L4 – empty email:** `users.store` saves an empty email if the Clerk token has no email claim. Fix: require the claim (reject the store and show a setup error) or fetch the email from Clerk on the server.
- **R3 – 4xx retries:** a 4xx without the `X-LendLoop-Receiver: n8n` header is retried on purpose, because the Codespaces tunnel answers 401 while n8n is down. Fix: with n8n on a stable host, treat every 4xx except 408 and 429 as permanent.
- **R4b – overlapping reminder runs:** two Flow 2 runs at the same moment (schedule plus manual) can both email the same borrower before either records it. Fix: a claim step in Convex before the email, or a single-run lock.
- **R5 – email fails after the ack:** Flow 1 answers 202 before it sends the email, so if the email fails the outbox row is already "delivered" and Admin can't retry it. The failure still shows in the n8n executions list, the admin alert email and a `workflow_error` row. Fix: acknowledge after sending, or have n8n report failed notifications through the write-back.
- **Labels change late at midnight:** queries use `Date.now()` for "today", and Convex caches a query result until its data changes, so "on loan" and "overdue" labels change after midnight UTC only on the next write. Fix: a daily cron that touches the data, or pass the date from the client.
- **Lists aren't paginated:** list queries look up related rows one at a time (N+1) and stop at 200–500 rows. Fix: paginate.
