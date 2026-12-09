import { afterEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import { api } from "./_generated/api";
import schema from "./schema";
import { addTool, setup } from "./test.helpers";
import { modules } from "./test.setup";

afterEach(() => vi.useRealTimers());

describe("(1) public list: name + category only, hides removed and on-loan tools", () => {
  test("returns exactly {_id, name, category} — no owner details", async () => {
    const s = await setup();
    await addTool(s, "alice", "Cordless drill");
    const list = await s.t.query(api.tools.listPublic, {}); // signed out
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
    expect(list[0]).toMatchObject({ name: "Cordless drill", category: "power_tools" });
    expect(JSON.stringify(list)).not.toMatch(/alice|ownerId|email/i);
  });

  test("hides removed tools and tools on loan today; keeps tools only booked later", async () => {
    const s = await setup();
    const removed = await addTool(s, "alice", "Removed saw");
    const onLoan = await addTool(s, "alice", "Lent ladder");
    await addTool(s, "alice", "Booked tent");
    await addTool(s, "alice", "Free rake");
    await s.as.alice.mutation(api.tools.remove, { toolId: removed });

    const loanNow = await s.as.bob.mutation(api.loans.request, { toolId: onLoan, startDate: "2026-12-09", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.approve, { loanId: loanNow });
    const tools = await s.as.alice.query(api.tools.mine, {});
    const tent = tools.find((x) => x.name === "Booked tent")!;
    const later = await s.as.bob.mutation(api.loans.request, { toolId: tent._id, startDate: "2026-12-20", endDate: "2026-12-21" });
    await s.as.alice.mutation(api.loans.approve, { loanId: later });

    const names = (await s.t.query(api.tools.listPublic, {})).map((x) => x.name).sort();
    expect(names).toEqual(["Booked tent", "Free rake"]);
  });
});

describe("(2) unauthenticated create throws", () => {
  test("tools.create without sign-in → UNAUTHENTICATED, nothing written", async () => {
    const t = convexTest(schema, modules);
    await expect(
      t.mutation(api.tools.create, { name: "Drill", category: "power_tools", condition: "good", description: "" }),
    ).rejects.toThrow("UNAUTHENTICATED");
    expect(await t.run((ctx) => ctx.db.query("tools").collect())).toHaveLength(0);
  });
});

describe("(3) a user can't update or delete another user's tool", () => {
  test("bob can't update alice's tool", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await expect(
      s.as.bob.mutation(api.tools.update, { toolId, name: "Mine now", category: "garden", condition: "worn", description: "" }),
    ).rejects.toThrow("FORBIDDEN");
    const tool = await s.t.run((ctx) => ctx.db.get(toolId));
    expect(tool?.name).toBe("Cordless drill");
  });

  test("bob can't delete alice's tool", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await expect(s.as.bob.mutation(api.tools.remove, { toolId })).rejects.toThrow("FORBIDDEN");
    expect((await s.t.run((ctx) => ctx.db.get(toolId)))?.removedAt).toBeUndefined();
  });

  test("the owner can update and delete their own tool (soft delete with removedBy)", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await s.as.alice.mutation(api.tools.update, { toolId, name: "  Hammer drill ", category: "power_tools", condition: "fair", description: "" });
    expect((await s.t.run((ctx) => ctx.db.get(toolId)))?.name).toBe("Hammer drill");
    await s.as.alice.mutation(api.tools.remove, { toolId });
    const tool = await s.t.run((ctx) => ctx.db.get(toolId));
    expect(tool?.removedBy).toBe(s.ids.alice);
    expect(tool?.removedAt).toBeTypeOf("number");
  });

  test("name and description length checks", async () => {
    const s = await setup();
    const base = { category: "garden" as const, condition: "good" as const, description: "" };
    await expect(s.as.alice.mutation(api.tools.create, { ...base, name: " a " })).rejects.toThrow("Name must be");
    await expect(s.as.alice.mutation(api.tools.create, { ...base, name: "x".repeat(61) })).rejects.toThrow("Name must be");
    await expect(
      s.as.alice.mutation(api.tools.create, { ...base, name: "Rake", description: "x".repeat(501) }),
    ).rejects.toThrow("Description must be");
  });
});

describe("(4) admin can remove any tool", () => {
  test("via admin.removeTool and via tools.remove", async () => {
    const s = await setup();
    const t1 = await addTool(s, "alice", "Drill");
    const t2 = await addTool(s, "bob", "Saw");
    await s.as.ada.mutation(api.admin.removeTool, { toolId: t1 });
    await s.as.ada.mutation(api.tools.remove, { toolId: t2 });
    const [a, b] = await s.t.run(async (ctx) => [await ctx.db.get(t1), await ctx.db.get(t2)]);
    expect(a?.removedBy).toBe(s.ids.ada);
    expect(b?.removedBy).toBe(s.ids.ada);
  });

  test("removal is blocked while an approved loan is open; pending requests get declined", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const approved = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.approve, { loanId: approved });
    await expect(s.as.ada.mutation(api.admin.removeTool, { toolId })).rejects.toThrow("lent out or booked");

    await s.as.alice.mutation(api.loans.markReturned, { loanId: approved });
    const pending = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-20", endDate: "2026-12-21" });
    await s.as.ada.mutation(api.admin.removeTool, { toolId });
    expect((await s.t.run((ctx) => ctx.db.get(pending)))?.status).toBe("declined");
  });
});
