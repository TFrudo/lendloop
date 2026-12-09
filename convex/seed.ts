// Demo data (PLAN.md §9.4). Internal = CLI only:  npm run seed  (npx convex run seed:demo)
// Safe to run again: every row is looked up first and only created if missing.
// Demo users can't sign in (no Clerk account); they only own and borrow tools.
// Seeded loans write no outbox events, so seeding never sends notifications.

import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { addDays, todayUTC } from "./lib/dates";
import type { Category, Condition, LoanStatus } from "./lib/validators";

const USERS = [
  { key: "alice", firstName: "Alice", trustedLender: true },
  { key: "bob", firstName: "Bob", trustedLender: false },
  { key: "carol", firstName: "Carol", trustedLender: false },
] as const;
type UserKey = (typeof USERS)[number]["key"];

const TOOLS: Array<{ owner: UserKey; name: string; category: Category; condition: Condition; description: string }> = [
  { owner: "alice", name: "Cordless drill", category: "power_tools", condition: "good", description: "18V, two batteries and a charger." },
  { owner: "alice", name: "Hedge trimmer", category: "garden", condition: "fair", description: "Electric, 10 m cable." },
  { owner: "alice", name: "Two-person tent", category: "camping", condition: "like_new", description: "Used twice. Pegs included." },
  { owner: "bob", name: "Socket set", category: "hand_tools", condition: "good", description: "Metric, 40 pieces." },
  { owner: "bob", name: "Stand mixer", category: "kitchen", condition: "like_new", description: "With dough hook and whisk." },
  { owner: "bob", name: "Pressure washer", category: "cleaning", condition: "worn", description: "Works fine, a bit scratched." },
  { owner: "carol", name: "Lawn mower", category: "garden", condition: "good", description: "Petrol, self-propelled." },
  { owner: "carol", name: "Folding ladder", category: "other", condition: "fair", description: "3.5 m, aluminium." },
];

/** Loans relative to today (UTC). */
const LOANS: Array<{ tool: string; borrower: UserKey; from: number; to: number; status: LoanStatus }> = [
  { tool: "Stand mixer", borrower: "alice", from: 3, to: 5, status: "pending" }, // incoming for Bob
  { tool: "Lawn mower", borrower: "bob", from: -2, to: 3, status: "approved" }, // active loan
  { tool: "Cordless drill", borrower: "carol", from: -10, to: -4, status: "approved" }, // overdue (for Flow 2)
];

async function upsertUser(ctx: MutationCtx, u: (typeof USERS)[number]): Promise<[Id<"users">, boolean]> {
  const tokenIdentifier = `seed|${u.key}`;
  const existing = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
    .unique();
  if (existing) return [existing._id, false];
  const id = await ctx.db.insert("users", {
    tokenIdentifier,
    firstName: u.firstName,
    email: `${u.key}@example.test`, // reserved test domain: never a real inbox
    role: "user",
    trustedLender: u.trustedLender,
  });
  return [id, true];
}

export const demo = internalMutation({
  args: {},
  returns: v.object({ users: v.number(), tools: v.number(), loans: v.number() }),
  handler: async (ctx) => {
    const created = { users: 0, tools: 0, loans: 0 };
    const today = todayUTC();

    const userIds = {} as Record<UserKey, Id<"users">>;
    for (const u of USERS) {
      const [id, isNew] = await upsertUser(ctx, u);
      userIds[u.key] = id;
      if (isNew) created.users++;
    }

    const toolIds: Record<string, Id<"tools">> = {};
    for (const t of TOOLS) {
      const ownerId = userIds[t.owner];
      const mine = await ctx.db
        .query("tools")
        .withIndex("by_owner", (q) => q.eq("ownerId", ownerId))
        .collect();
      const existing = mine.find((x) => x.name === t.name);
      if (existing) {
        toolIds[t.name] = existing._id;
        continue;
      }
      toolIds[t.name] = await ctx.db.insert("tools", {
        ownerId,
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
      });
      created.tools++;
    }

    for (const l of LOANS) {
      const toolId = toolIds[l.tool];
      const borrowerId = userIds[l.borrower];
      // One seeded loan per tool + borrower + status, whatever day the seed runs.
      const existing = await ctx.db
        .query("loans")
        .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", l.status))
        .collect();
      if (existing.some((x) => x.borrowerId === borrowerId)) continue;
      const tool = (await ctx.db.get(toolId))!;
      await ctx.db.insert("loans", {
        toolId,
        ownerId: tool.ownerId,
        borrowerId,
        startDate: addDays(today, l.from),
        endDate: addDays(today, l.to),
        status: l.status,
        ...(l.status === "approved" ? { decidedAt: Date.now() } : {}),
      });
      created.loans++;
    }

    return created;
  },
});
