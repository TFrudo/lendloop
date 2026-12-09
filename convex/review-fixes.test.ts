// Tests for the review findings on 2323409 (L1, L2).
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addTool, setup } from "./test.helpers";

afterEach(() => vi.useRealTimers());

describe("L1: admin.users never returns emails", () => {
  test("rows have no email key and contain no email address", async () => {
    const s = await setup();
    const rows = await s.as.ada.query(api.admin.users, {});
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row).not.toHaveProperty("email");
      expect(Object.keys(row).sort()).toEqual(["_id", "firstName", "role", "trustedLender"]);
    }
    expect(JSON.stringify(rows)).not.toMatch(/@example\.test/);
  });
});

describe("L2: admin.retryOutbox retries failed rows only", () => {
  test("retry on a delivered row is rejected and the row is unchanged", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    const outboxId = await s.t.run(async (ctx) => (await ctx.db.query("outbox").first())!._id);
    await s.t.run((ctx) => ctx.db.patch(outboxId, { status: "delivered", attempts: 1 }));

    await expect(s.as.ada.mutation(api.admin.retryOutbox, { outboxId })).rejects.toThrow(
      "Only failed events can be retried.",
    );
    expect(await s.t.run((ctx) => ctx.db.get(outboxId))).toMatchObject({ status: "delivered", attempts: 1 });
  });

  test("retry on a failed row still works", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    const outboxId = await s.t.run(async (ctx) => (await ctx.db.query("outbox").first())!._id);
    await s.t.run((ctx) => ctx.db.patch(outboxId, { status: "failed", attempts: 6 }));

    await s.as.ada.mutation(api.admin.retryOutbox, { outboxId });
    expect(await s.t.run((ctx) => ctx.db.get(outboxId))).toMatchObject({ status: "pending", attempts: 0 });
  });
});
