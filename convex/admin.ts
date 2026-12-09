import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { adminMutation, adminQuery } from "./lib/auth";
import { todayUTC } from "./lib/dates";
import { isOverdue } from "./lib/rules";
import { getActiveTool, softDeleteTool, toolAvailability } from "./lib/tools";
import { automationKind, availability, category, loanStatus, outboxType, role } from "./lib/validators";

// Admin-only functions (R1–R3, N6). Every public function here uses adminQuery/adminMutation,
// so a non-admin gets FORBIDDEN from the server whatever the UI shows.

const PAGE = 500; // demo-sized cap; PRODUCTION.md: paginate

/**
 * Make an existing user admin. Internal = callable only from the CLI/dashboard, never from a browser:
 *   npx convex run admin:grant '{"email":"someone@example.com"}'
 * There is deliberately no UI path to become admin.
 */
export const grant = internalMutation({
  args: { email: v.string() },
  returns: v.object({ userId: v.id("users"), role }),
  handler: async (ctx, { email }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email.trim().toLowerCase()))
      .unique();
    if (!user) throw new ConvexError("No user with that email. Sign in to the app once first.");
    if (user.role !== "admin") await ctx.db.patch(user._id, { role: "admin" });
    return { userId: user._id, role: "admin" as const };
  },
});

/**
 * Admin → Users tab: everyone, for the Trusted Lender switch.
 * No email: emails never reach another user's browser, admins included (§2.10 #5).
 */
export const users = adminQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      firstName: v.string(),
      role,
      trustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const rows = await ctx.db.query("users").take(500);
    return rows.map(({ _id, firstName, role, trustedLender }) => ({ _id, firstName, role, trustedLender }));
  },
});

/** R2: every loan, optionally one status. */
export const allLoans = adminQuery({
  args: { status: v.optional(loanStatus) },
  returns: v.array(
    v.object({
      _id: v.id("loans"),
      toolName: v.string(),
      ownerFirstName: v.string(),
      borrowerFirstName: v.string(),
      startDate: v.string(),
      endDate: v.string(),
      status: loanStatus,
      isOverdue: v.boolean(),
      _creationTime: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const today = todayUTC();
    const loans = args.status
      ? await ctx.db
          .query("loans")
          .withIndex("by_status_end", (q) => q.eq("status", args.status!))
          .order("desc")
          .take(PAGE)
      : await ctx.db.query("loans").order("desc").take(PAGE);
    const rows = [];
    for (const loan of loans) {
      const tool = await ctx.db.get(loan.toolId);
      const owner = await ctx.db.get(loan.ownerId);
      const borrower = await ctx.db.get(loan.borrowerId);
      rows.push({
        _id: loan._id,
        toolName: tool?.name ?? "Removed tool",
        ownerFirstName: owner?.firstName ?? "Unknown",
        borrowerFirstName: borrower?.firstName ?? "Unknown",
        startDate: loan.startDate,
        endDate: loan.endDate,
        status: loan.status,
        isOverdue: isOverdue(loan, today),
        _creationTime: loan._creationTime,
      });
    }
    return rows;
  },
});

/** R1: every listing, including removed ones (audit trail). */
export const allTools = adminQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category,
      ownerFirstName: v.string(),
      removedAt: v.optional(v.number()),
      availability,
    }),
  ),
  handler: async (ctx) => {
    const today = todayUTC();
    const tools = await ctx.db.query("tools").order("desc").take(PAGE);
    const rows = [];
    for (const tool of tools) {
      const owner = await ctx.db.get(tool.ownerId);
      rows.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        ownerFirstName: owner?.firstName ?? "Unknown",
        removedAt: tool.removedAt,
        availability: await toolAvailability(ctx, tool._id, today),
      });
    }
    return rows;
  },
});

/** N6: failures that need attention (Admin → Automation). */
export const failedAutomation = adminQuery({
  args: {},
  returns: v.object({
    outbox: v.array(
      v.object({
        _id: v.id("outbox"),
        eventId: v.string(),
        type: outboxType,
        loanId: v.id("loans"),
        attempts: v.number(),
        lastError: v.optional(v.string()),
        _creationTime: v.number(),
      }),
    ),
    events: v.array(
      v.object({
        _id: v.id("automationEvents"),
        kind: automationKind,
        loanId: v.optional(v.id("loans")),
        workflow: v.string(),
        executionId: v.string(),
        detail: v.optional(v.string()),
        at: v.number(),
      }),
    ),
  }),
  handler: async (ctx) => {
    const outbox = await ctx.db
      .query("outbox")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(PAGE);
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(PAGE);
    return {
      outbox: outbox.map(({ _id, eventId, type, loanId, attempts, lastError, _creationTime }) => ({
        _id, eventId, type, loanId, attempts, lastError, _creationTime,
      })),
      events: events.map(({ _id, kind, loanId, workflow, executionId, detail, at }) => ({
        _id, kind, loanId, workflow, executionId, detail, at,
      })),
    };
  },
});

/** R1: remove any listing (soft delete, removedBy = this admin). */
export const removeTool = adminMutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await getActiveTool(ctx, toolId);
    await softDeleteTool(ctx, tool, ctx.user._id);
    return null;
  },
});

/** R3: mark (or unmark) a lender as Trusted Lender. */
export const setTrustedLender = adminMutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    const user = await ctx.db.get(userId);
    if (!user) throw new ConvexError("User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
    return null;
  },
});

/**
 * N6: send a FAILED outbox event again (§2.8: only failed rows get Retry). Keeps the same
 * eventId, so n8n's duplicate check stops a second email if the first delivery actually arrived.
 */
export const retryOutbox = adminMutation({
  args: { outboxId: v.id("outbox") },
  returns: v.null(),
  handler: async (ctx, { outboxId }) => {
    const row = await ctx.db.get(outboxId);
    if (!row) throw new ConvexError("Event not found.");
    if (row.status === "pending") throw new ConvexError("This event is already queued.");
    if (row.status !== "failed") throw new ConvexError("Only failed events can be retried.");
    await ctx.db.patch(outboxId, { status: "pending", attempts: 0, lastError: undefined, nextAttemptAt: undefined });
    await ctx.scheduler.runAfter(0, internal.outbox.deliver, { eventId: row.eventId });
    return null;
  },
});
