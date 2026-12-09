// Convex → n8n deliveries (PLAN.md §2.8). The outbox row is written in the SAME transaction
// as the loan status change, so an event can never be lost; delivery happens afterwards:
//
//   enqueue (in the mutation) → deliver (action: build payload, sign, POST) → markResult (mutation)
//
//   2xx                       → delivered
//   408 / 429 / 5xx / network → retry after 10 s, 30 s, 2 min, 10 min, 30 min (6 attempts in all) → failed
//   other 4xx FROM n8n        → failed at once (e.g. bad signature: retrying won't help)
//   other 4xx NOT from n8n    → retry: the Codespaces tunnel answers 401 while n8n is down/restarting.
//                               n8n's own replies carry the header X-LendLoop-Receiver: n8n.
//
// Failed rows show on Admin → Automation with a Retry button (admin.retryOutbox).

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { SIGNATURE_HEADER, sign, TIMESTAMP_HEADER } from "./lib/hmac";
import type { OutboxType } from "./lib/validators";

export const MAX_ATTEMPTS = 6;
/** Wait before attempt 2, 3, 4, 5, 6. */
export const RETRY_DELAYS_MS = [10_000, 30_000, 120_000, 600_000, 1_800_000];
const TIMEOUT_MS = 10_000;
/** Set by n8n's "Respond" nodes, so a 4xx from n8n itself can be told apart from one by a proxy in front of it. */
export const RECEIVER_HEADER = "X-LendLoop-Receiver";

/** Record one loan event and schedule its delivery. Call from inside a mutation. */
export async function enqueue(ctx: MutationCtx, type: OutboxType, loanId: Id<"loans">): Promise<string> {
  const eventId = crypto.randomUUID(); // n8n dedupes on this, so a retried delivery never sends twice
  await ctx.db.insert("outbox", { eventId, type, loanId, status: "pending", attempts: 0 });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { eventId });
  return eventId;
}

/** Who gets the email: the owner hears about requests/cancellations, the borrower about decisions. */
function recipientRole(type: OutboxType): "owner" | "borrower" {
  return type === "loan.requested" || type === "loan.cancelled" ? "owner" : "borrower";
}

const payloadValidator = v.object({
  eventId: v.string(),
  type: v.string(),
  occurredAt: v.string(),
  loan: v.object({ id: v.string(), startDate: v.string(), endDate: v.string() }),
  tool: v.object({ name: v.string() }),
  recipient: v.object({ firstName: v.string(), email: v.string() }),
  counterpartFirstName: v.string(),
});

/**
 * The webhook body (§2.8): only what the email needs. No ids of people, no descriptions, no history.
 * Returns null if the event is gone or no longer pending (nothing to send).
 */
export const payload = internalQuery({
  args: { eventId: v.string() },
  returns: v.union(v.null(), payloadValidator),
  handler: async (ctx, { eventId }) => {
    const row = await ctx.db
      .query("outbox")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (!row || row.status !== "pending") return null;
    const loan = await ctx.db.get(row.loanId);
    if (!loan) return null;
    const tool = await ctx.db.get(loan.toolId);
    const owner = await ctx.db.get(loan.ownerId);
    const borrower = await ctx.db.get(loan.borrowerId);
    if (!tool || !owner || !borrower) return null;

    const [recipient, counterpart]: [Doc<"users">, Doc<"users">] =
      recipientRole(row.type) === "owner" ? [owner, borrower] : [borrower, owner];
    return {
      eventId: row.eventId,
      type: row.type,
      occurredAt: new Date(row._creationTime).toISOString(),
      loan: { id: loan._id, startDate: loan.startDate, endDate: loan.endDate },
      tool: { name: tool.name },
      recipient: { firstName: recipient.firstName, email: recipient.email },
      counterpartFirstName: counterpart.firstName,
    };
  },
});

type Outcome = { kind: "delivered" } | { kind: "retry"; error: string } | { kind: "failed"; error: string };

/** Sign and POST one event to n8n, then record the outcome. */
export const deliver = internalAction({
  args: { eventId: v.string() },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const body = await ctx.runQuery(internal.outbox.payload, { eventId });
    if (!body) return null; // already delivered/failed, or loan gone

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.HMAC_SECRET_CONVEX_TO_N8N;
    let outcome: Outcome;
    if (!url || !secret) {
      outcome = { kind: "retry", error: "N8N_WEBHOOK_URL or HMAC_SECRET_CONVEX_TO_N8N not set" };
    } else {
      const raw = JSON.stringify(body);
      const { pathname, search } = new URL(url);
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = await sign(secret, timestamp, "POST", pathname + search, raw);
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", [TIMESTAMP_HEADER]: timestamp, [SIGNATURE_HEADER]: signature },
          body: raw,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const fromN8n = res.headers.get(RECEIVER_HEADER) === "n8n";
        if (res.ok) outcome = { kind: "delivered" };
        else if (res.status === 408 || res.status === 429 || res.status >= 500) outcome = { kind: "retry", error: `HTTP ${res.status}` };
        else if (!fromN8n) outcome = { kind: "retry", error: `HTTP ${res.status} (not from n8n)` };
        else outcome = { kind: "failed", error: `HTTP ${res.status}` };
      } catch (err) {
        // Network error or timeout. Only the error name: never echo URLs or bodies into the log.
        outcome = { kind: "retry", error: err instanceof Error ? `network: ${err.name}` : "network error" };
      }
    }
    await ctx.runMutation(internal.outbox.markResult, { eventId, ...outcome });
    return null;
  },
});

export const markResult = internalMutation({
  args: {
    eventId: v.string(),
    kind: v.union(v.literal("delivered"), v.literal("retry"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { eventId, kind, error }) => {
    const row = await ctx.db
      .query("outbox")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique();
    if (!row || row.status !== "pending") return null;
    const attempts = row.attempts + 1;

    if (kind === "delivered") {
      await ctx.db.patch(row._id, { status: "delivered", attempts, lastError: undefined, nextAttemptAt: undefined });
    } else if (kind === "retry" && attempts < MAX_ATTEMPTS) {
      const delay = RETRY_DELAYS_MS[attempts - 1];
      await ctx.db.patch(row._id, { attempts, lastError: error, nextAttemptAt: Date.now() + delay });
      await ctx.scheduler.runAfter(delay, internal.outbox.deliver, { eventId });
    } else {
      await ctx.db.patch(row._id, { status: "failed", attempts, lastError: error, nextAttemptAt: undefined });
    }
    return null;
  },
});
