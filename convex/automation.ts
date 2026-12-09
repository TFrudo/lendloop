// n8n → Convex write-backs (PLAN.md §2.8). Internal only: reached through http.ts after the
// HMAC signature check, never from a browser.

import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween, todayUTC } from "./lib/dates";
import { automationKind, automationStatus } from "./lib/validators";

export const DETAIL_MAX = 200;
export const OVERDUE_MAX = 200;

/** Key of the one "sent" reminder a loan may get per UTC day. */
export const overdueKey = (loanId: string, date: string) => `overdue:${loanId}:${date}`;

/**
 * Approved loans past their end date (UTC) that have no "sent" reminder for today yet, max 200.
 * Only what the reminder email needs: tool name, dates, borrower first name + email.
 */
export const overdueLoans = internalQuery({
  args: {},
  returns: v.object({
    date: v.string(),
    loans: v.array(
      v.object({
        loanId: v.id("loans"),
        toolName: v.string(),
        endDate: v.string(),
        daysOverdue: v.number(),
        borrower: v.object({ firstName: v.string(), email: v.string() }),
      }),
    ),
  }),
  handler: async (ctx) => {
    const date = todayUTC();
    const loans = [];
    const overdue = ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", date));
    for await (const loan of overdue) {
      if (loans.length >= OVERDUE_MAX) break;
      const reminded = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", overdueKey(loan._id, date)))
        .first();
      if (reminded?.status === "sent") continue;
      const tool = await ctx.db.get(loan.toolId);
      const borrower = await ctx.db.get(loan.borrowerId);
      if (!tool || !borrower) continue;
      loans.push({
        loanId: loan._id,
        toolName: tool.name,
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, date),
        borrower: { firstName: borrower.firstName, email: borrower.email },
      });
    }
    return { date, loans };
  },
});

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
