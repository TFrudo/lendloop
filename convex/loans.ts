// Borrow requests and loans: the state machine from PLAN.md §2.6.
//
//   request       borrower (not owner)   — → pending
//   cancel        borrower               pending → cancelled
//   approve       owner                  pending → approved (+ auto-decline overlapping pending)
//   decline       owner                  pending → declined
//   markReturned  owner                  approved → returned
//
// Every status change writes one outbox event in the same transaction (see outbox.ts).
// Convex mutations are serializable transactions, so two approvals can't both win the same dates.

import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { enqueue } from "./outbox";
import { FORBIDDEN, userMutation, userQuery } from "./lib/auth";
import { isValidISODate, todayUTC } from "./lib/dates";
import { isOverdue, loanLengthDays, MAX_LOAN_DAYS, overlaps } from "./lib/rules";
import { getActiveTool } from "./lib/tools";
import { automationKind, automationStatus, loanStatus } from "./lib/validators";

const PAGE = 200; // demo-sized cap; PRODUCTION.md: paginate

async function getLoan(ctx: QueryCtx, loanId: Id<"loans">): Promise<Doc<"loans">> {
  const loan = await ctx.db.get(loanId);
  if (!loan) throw new ConvexError("Request not found.");
  return loan;
}

async function approvedLoansOf(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

export const request = userMutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const tool = await getActiveTool(ctx, toolId);
    if (tool.ownerId === ctx.user._id) throw new ConvexError("You can't borrow your own tool.");

    if (!isValidISODate(startDate) || !isValidISODate(endDate)) throw new ConvexError("Dates must be YYYY-MM-DD.");
    if (startDate < todayUTC()) throw new ConvexError("The start date can't be in the past.");
    if (endDate < startDate) throw new ConvexError("The end date must be on or after the start date.");
    const range = { startDate, endDate };
    if (loanLengthDays(range) > MAX_LOAN_DAYS) throw new ConvexError(`A loan can be at most ${MAX_LOAN_DAYS} days.`);

    if ((await approvedLoansOf(ctx, toolId)).some((l) => overlaps(l, range))) {
      throw new ConvexError("The tool is already booked for some of these dates.");
    }
    const myPending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .collect();
    if (myPending.some((l) => l.borrowerId === ctx.user._id && overlaps(l, range))) {
      throw new ConvexError("You already have a pending request for these dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: ctx.user._id,
      startDate,
      endDate,
      status: "pending",
    });
    await enqueue(ctx, "loan.requested", loanId);
    return loanId;
  },
});

/** Borrower withdraws their own pending request. */
export const cancel = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await getLoan(ctx, loanId);
    if (loan.borrowerId !== ctx.user._id) throw new ConvexError(FORBIDDEN);
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueue(ctx, "loan.cancelled", loanId);
    return null;
  },
});

/** Owner approves; other pending requests that overlap are declined automatically. */
export const approve = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await getLoan(ctx, loanId);
    if (loan.ownerId !== ctx.user._id) throw new ConvexError(FORBIDDEN);
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be approved.");
    if (loan.endDate < todayUTC()) throw new ConvexError("This request has already ended. Decline it instead.");
    if ((await approvedLoansOf(ctx, loan.toolId)).some((l) => overlaps(l, loan))) {
      throw new ConvexError("These dates overlap a loan you already approved.");
    }

    const now = Date.now();
    await ctx.db.patch(loanId, { status: "approved", decidedAt: now });
    await enqueue(ctx, "loan.approved", loanId);

    const otherPending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", loan.toolId).eq("status", "pending"))
      .collect();
    for (const other of otherPending) {
      if (other._id !== loanId && overlaps(other, loan)) {
        await ctx.db.patch(other._id, { status: "declined", decidedAt: now });
        await enqueue(ctx, "loan.declined", other._id);
      }
    }
    return null;
  },
});

export const decline = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await getLoan(ctx, loanId);
    if (loan.ownerId !== ctx.user._id) throw new ConvexError(FORBIDDEN);
    if (loan.status !== "pending") throw new ConvexError("Only pending requests can be declined.");
    await ctx.db.patch(loanId, { status: "declined", decidedAt: Date.now() });
    await enqueue(ctx, "loan.declined", loanId);
    return null;
  },
});

export const markReturned = userMutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await getLoan(ctx, loanId);
    if (loan.ownerId !== ctx.user._id) throw new ConvexError(FORBIDDEN);
    if (loan.status !== "approved") throw new ConvexError("Only active loans can be marked returned.");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueue(ctx, "loan.returned", loanId);
    return null;
  },
});

// ---- Views ("My requests", "Incoming requests") ----

const lastAutomation = v.union(
  v.null(),
  v.object({ kind: automationKind, status: automationStatus, at: v.number() }),
);

const loanRow = v.object({
  _id: v.id("loans"),
  toolId: v.id("tools"),
  toolName: v.string(),
  otherFirstName: v.string(), // the other party's first name only
  startDate: v.string(),
  endDate: v.string(),
  status: loanStatus,
  isOverdue: v.boolean(),
  lastAutomation, // N7: "Reminder sent 2 days ago"
});

async function toRows(ctx: QueryCtx, loans: Doc<"loans">[], otherParty: "ownerId" | "borrowerId") {
  const today = todayUTC();
  const rows = [];
  for (const loan of loans) {
    const tool = await ctx.db.get(loan.toolId);
    const other = await ctx.db.get(loan[otherParty]);
    const event = await ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .first();
    rows.push({
      _id: loan._id,
      toolId: loan.toolId,
      toolName: tool?.name ?? "Removed tool",
      otherFirstName: other?.firstName ?? "Unknown",
      startDate: loan.startDate,
      endDate: loan.endDate,
      status: loan.status,
      isOverdue: isOverdue(loan, today),
      lastAutomation: event ? { kind: event.kind, status: event.status, at: event.at } : null,
    });
  }
  return rows;
}

/** Requests the caller made (as borrower). */
export const myRequests = userQuery({
  args: {},
  returns: v.array(loanRow),
  handler: async (ctx) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", ctx.user._id))
      .order("desc")
      .take(PAGE);
    return await toRows(ctx, loans, "ownerId");
  },
});

/** Requests on the caller's tools (as owner). */
export const incoming = userQuery({
  args: {},
  returns: v.array(loanRow),
  handler: async (ctx) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", ctx.user._id))
      .order("desc")
      .take(PAGE);
    return await toRows(ctx, loans, "borrowerId");
  },
});
