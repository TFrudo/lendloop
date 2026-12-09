// n8n → Convex write-backs (PLAN.md §2.8). Internal only: reached through http.ts after the
// HMAC signature check, never from a browser.

import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { automationKind, automationStatus } from "./lib/validators";

export const DETAIL_MAX = 200;

/**
 * Store one automation event, once. The same idempotencyKey again (an n8n retry) writes nothing.
 * Keys: notify:<eventId> · overdue:<loanId>:<YYYY-MM-DD> · error:<executionId>
 */
export const record = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.optional(v.string()),
    kind: automationKind,
    status: automationStatus,
    workflow: v.string(),
    executionId: v.string(),
    detail: v.optional(v.string()),
  },
  returns: v.union(v.literal("created"), v.literal("duplicate"), v.literal("invalid")),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    if (existing) return "duplicate";

    let loanId = undefined;
    if (args.loanId !== undefined) {
      const id = ctx.db.normalizeId("loans", args.loanId);
      if (!id || !(await ctx.db.get(id))) return "invalid";
      loanId = id;
    }
    await ctx.db.insert("automationEvents", {
      idempotencyKey: args.idempotencyKey,
      loanId,
      kind: args.kind,
      status: args.status,
      workflow: args.workflow,
      executionId: args.executionId,
      detail: args.detail?.slice(0, DETAIL_MAX),
      at: Date.now(),
    });
    return "created";
  },
});
