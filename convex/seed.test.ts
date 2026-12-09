import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { addDays } from "./lib/dates";
import schema from "./schema";
import { modules } from "./test.setup";

afterEach(() => vi.useRealTimers());

describe("seed:demo", () => {
  test("creates demo data once; a second run adds nothing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
    const t = convexTest(schema, modules);

    expect(await t.mutation(internal.seed.demo, {})).toEqual({ users: 3, tools: 8, loans: 3 });
    expect(await t.mutation(internal.seed.demo, {})).toEqual({ users: 0, tools: 0, loans: 0 });

    const [users, tools, loans, outbox] = await t.run(async (ctx) => [
      await ctx.db.query("users").collect(),
      await ctx.db.query("tools").collect(),
      await ctx.db.query("loans").collect(),
      await ctx.db.query("outbox").collect(),
    ]);
    expect(users).toHaveLength(3);
    expect(users.every((u) => u.email.endsWith("@example.test") && u.role === "user")).toBe(true);
    expect(tools).toHaveLength(8);
    expect(loans.map((l) => l.status).sort()).toEqual(["approved", "approved", "pending"]);
    expect(outbox).toHaveLength(0); // seeding sends no notifications

    // One overdue loan, one active loan, one future pending request
    expect(loans.filter((l) => l.status === "approved" && l.endDate < "2026-12-09")).toHaveLength(1);
    expect(loans.filter((l) => l.status === "approved" && l.startDate <= "2026-12-09" && l.endDate >= "2026-12-09")).toHaveLength(1);

    // Public list: the 2 tools on loan today are hidden
    expect(await t.query(api.tools.listPublic, {})).toHaveLength(6);
  });

  test("addDays crosses months and goes back", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-12-09", -10)).toBe("2026-11-29");
  });
});
