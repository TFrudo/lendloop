import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  automationKind,
  automationStatus,
  category,
  condition,
  loanStatus,
  outboxStatus,
  outboxType,
  role,
} from "./lib/validators";

// Data model: PLAN.md §2.5. Field rules (lengths, date formats) are checked in the mutations.
export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(), // from ctx.auth.getUserIdentity()
    firstName: v.string(),
    email: v.string(), // never sent to another user's browser
    role, // "user" by default; "admin" only via the admin:grant CLI mutation
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(), // 2–60 chars, trimmed
    category,
    condition,
    description: v.string(), // 0–500 chars
    // Soft delete = audit trail (who removed it, when)
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"]),

  // A borrow request becomes a loan when approved.
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"), // copied from the tool → fast "incoming" queries
    borrowerId: v.id("users"),
    startDate: v.string(), // "YYYY-MM-DD", UTC
    endDate: v.string(), // "YYYY-MM-DD", UTC
    status: loanStatus,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Convex → n8n deliveries (written in the same transaction as the status change).
  outbox: defineTable({
    eventId: v.string(), // crypto.randomUUID(); n8n dedupes on it
    type: outboxType,
    loanId: v.id("loans"),
    status: outboxStatus,
    attempts: v.number(),
    lastError: v.optional(v.string()),
    nextAttemptAt: v.optional(v.number()),
  })
    .index("by_event", ["eventId"])
    .index("by_status", ["status"]),

  // n8n → Convex write-backs (activity log). No personal data.
  automationEvents: defineTable({
    idempotencyKey: v.string(), // unique, enforced in the mutation via by_key
    loanId: v.optional(v.id("loans")),
    kind: automationKind,
    status: automationStatus,
    workflow: v.string(),
    executionId: v.string(),
    detail: v.optional(v.string()), // ≤ 200 chars, no personal data
    at: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"])
    .index("by_status", ["status"]),
});
