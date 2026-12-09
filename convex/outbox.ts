// Convex → n8n deliveries (PLAN.md §2.8). The outbox row is written in the SAME transaction
// as the loan status change, so an event can never be lost; delivery happens afterwards.

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type MutationCtx } from "./_generated/server";
import type { OutboxType } from "./lib/validators";

/** Record one loan event and schedule its delivery. Call from inside a mutation. */
export async function enqueue(ctx: MutationCtx, type: OutboxType, loanId: Id<"loans">): Promise<string> {
  const eventId = crypto.randomUUID(); // n8n dedupes on this, so a retried delivery never sends twice
  await ctx.db.insert("outbox", { eventId, type, loanId, status: "pending", attempts: 0 });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { eventId });
  return eventId;
}

/**
 * Phase 4 stub: does nothing yet. Phase 6 builds the payload, signs it (HMAC),
 * POSTs it to n8n and records the result with retries.
 */
export const deliver = internalAction({
  args: { eventId: v.string() },
  returns: v.null(),
  handler: async () => null,
});
