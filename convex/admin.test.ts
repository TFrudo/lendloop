import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import * as adminModule from "./admin";
import { addTool, setup } from "./test.helpers";

afterEach(() => vi.useRealTimers());

describe("(10) non-admin is blocked from every admin function", () => {
  test("every public admin query and mutation → FORBIDDEN for a normal user", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    const outboxId = await s.t.run(async (ctx) => (await ctx.db.query("outbox").first())!._id);
    await s.t.run((ctx) => ctx.db.patch(outboxId, { status: "failed" }));

    const calls: Array<[string, () => Promise<unknown>]> = [
      ["users", () => s.as.bob.query(api.admin.users, {})],
      ["allLoans", () => s.as.bob.query(api.admin.allLoans, {})],
      ["allTools", () => s.as.bob.query(api.admin.allTools, {})],
      ["failedAutomation", () => s.as.bob.query(api.admin.failedAutomation, {})],
      ["removeTool", () => s.as.bob.mutation(api.admin.removeTool, { toolId })],
      ["setTrustedLender", () => s.as.bob.mutation(api.admin.setTrustedLender, { userId: s.ids.bob, trusted: true })],
      ["retryOutbox", () => s.as.bob.mutation(api.admin.retryOutbox, { outboxId })],
    ];
    for (const [name, call] of calls) {
      await expect(call(), name).rejects.toThrow("FORBIDDEN");
    }

    // Nothing changed
    const [tool, bob, row] = await s.t.run(async (ctx) => [
      await ctx.db.get(toolId),
      await ctx.db.get(s.ids.bob),
      await ctx.db.get(outboxId),
    ]);
    expect(tool?.removedAt).toBeUndefined();
    expect(bob?.trustedLender).toBe(false);
    expect(row?.status).toBe("failed");
    expect(loanId).toBeDefined();
  });

  test("the test above covers every public function in admin.ts", () => {
    const covered = ["users", "allLoans", "allTools", "failedAutomation", "removeTool", "setTrustedLender", "retryOutbox"];
    // Registered Convex functions carry an isPublic flag; grant is internal (CLI only), see auth.test.ts.
    const publicFns = Object.entries(adminModule)
      .filter(([, fn]) => (fn as { isPublic?: boolean }).isPublic === true)
      .map(([name]) => name);
    expect(publicFns.sort()).toEqual(covered.sort());
    expect((adminModule.grant as unknown as { isInternal?: boolean }).isInternal).toBe(true);
  });
});

describe("admin functions work for an admin", () => {
  test("setTrustedLender, allLoans, allTools, failedAutomation, retryOutbox", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });

    await s.as.ada.mutation(api.admin.setTrustedLender, { userId: s.ids.alice, trusted: true });
    const cards = await s.as.bob.query(api.tools.list, {});
    expect(cards[0]).toMatchObject({ ownerFirstName: "Alice", ownerTrustedLender: true, isMine: false });

    expect(await s.as.ada.query(api.admin.allLoans, {})).toHaveLength(1);
    expect(await s.as.ada.query(api.admin.allLoans, { status: "approved" })).toHaveLength(0);
    expect(await s.as.ada.query(api.admin.allTools, {})).toHaveLength(1);

    const outboxId = await s.t.run(async (ctx) => (await ctx.db.query("outbox").first())!._id);
    await s.t.run((ctx) => ctx.db.patch(outboxId, { status: "failed", attempts: 6, lastError: "HTTP 500" }));
    const failed = await s.as.ada.query(api.admin.failedAutomation, {});
    expect(failed.outbox).toHaveLength(1);

    await s.as.ada.mutation(api.admin.retryOutbox, { outboxId });
    const row = await s.t.run((ctx) => ctx.db.get(outboxId));
    expect(row).toMatchObject({ status: "pending", attempts: 0 });
    expect(row?.lastError).toBeUndefined();
    await expect(s.as.ada.mutation(api.admin.retryOutbox, { outboxId })).rejects.toThrow("already queued");
  });
});
