import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { addTool, outboxRows, setup, type Setup } from "./test.helpers";

afterEach(() => vi.useRealTimers());

async function loanStatus(s: Setup, loanId: Id<"loans">) {
  return (await s.t.run((ctx) => ctx.db.get(loanId)))?.status;
}

describe("(5) can't request own tool", () => {
  test("owner requesting their own tool is rejected", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await expect(
      s.as.alice.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" }),
    ).rejects.toThrow("can't borrow your own tool");
  });
});

describe("(6) bad dates rejected", () => {
  const cases: Array<[string, string, string, string]> = [
    ["start in the past", "2026-12-08", "2026-12-10", "can't be in the past"],
    ["end before start", "2026-12-12", "2026-12-11", "on or after the start date"],
    ["longer than 14 days", "2026-12-10", "2026-12-24", "at most 14 days"],
    ["not a real date", "2026-02-30", "2026-03-01", "YYYY-MM-DD"],
    ["wrong format", "10/12/2026", "2026-12-11", "YYYY-MM-DD"],
  ];
  test.each(cases)("%s", async (_label, startDate, endDate, message) => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await expect(s.as.bob.mutation(api.loans.request, { toolId, startDate, endDate })).rejects.toThrow(message);
  });

  test("boundaries are allowed: start today, exactly 14 days", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await expect(
      s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-09", endDate: "2026-12-22" }),
    ).resolves.toBeDefined();
  });

  test("a borrower can't stack overlapping pending requests on the same tool", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-12" });
    await expect(
      s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-12", endDate: "2026-12-13" }),
    ).rejects.toThrow("already have a pending request");
  });

  test("requests that overlap an approved loan are rejected", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-12" });
    await s.as.alice.mutation(api.loans.approve, { loanId });
    await expect(
      s.as.ada.mutation(api.loans.request, { toolId, startDate: "2026-12-12", endDate: "2026-12-14" }),
    ).rejects.toThrow("already booked");
  });
});

describe("(7) only the owner approves / declines / marks returned", () => {
  test("borrower can't approve their own request; strangers can't act at all", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });

    await expect(s.as.bob.mutation(api.loans.approve, { loanId })).rejects.toThrow("FORBIDDEN");
    await expect(s.as.bob.mutation(api.loans.decline, { loanId })).rejects.toThrow("FORBIDDEN");
    await expect(s.as.ada.mutation(api.loans.approve, { loanId })).rejects.toThrow("FORBIDDEN"); // admin is not the owner
    expect(await loanStatus(s, loanId)).toBe("pending");

    await s.as.alice.mutation(api.loans.approve, { loanId });
    expect(await loanStatus(s, loanId)).toBe("approved");

    await expect(s.as.bob.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("FORBIDDEN");
    await s.as.alice.mutation(api.loans.markReturned, { loanId });
    expect(await loanStatus(s, loanId)).toBe("returned");
  });

  test("owner can decline; wrong-state transitions are rejected", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await expect(s.as.alice.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("Only active loans");
    await s.as.alice.mutation(api.loans.decline, { loanId });
    expect(await loanStatus(s, loanId)).toBe("declined");
    await expect(s.as.alice.mutation(api.loans.approve, { loanId })).rejects.toThrow("Only pending");
  });

  test("views show each side only their own loans, with first names only", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });

    const incoming = await s.as.alice.query(api.loans.incoming, {});
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({ toolName: "Cordless drill", otherFirstName: "Bob", status: "pending", lastAutomation: null });
    expect(JSON.stringify(incoming)).not.toMatch(/@example\.test/);
    expect(await s.as.bob.query(api.loans.myRequests, {})).toHaveLength(1);
    expect(await s.as.ada.query(api.loans.incoming, {})).toHaveLength(0);
    expect(await s.as.ada.query(api.loans.myRequests, {})).toHaveLength(0);
  });
});

describe("(8) approve rejects overlap and auto-declines overlapping pending", () => {
  test("approving one request declines the overlapping ones, keeps the others", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const winner = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-12" });
    const clash = await s.as.ada.mutation(api.loans.request, { toolId, startDate: "2026-12-12", endDate: "2026-12-14" });
    const later = await s.as.ada.mutation(api.loans.request, { toolId, startDate: "2026-12-15", endDate: "2026-12-16" });

    await s.as.alice.mutation(api.loans.approve, { loanId: winner });
    expect(await loanStatus(s, winner)).toBe("approved");
    expect(await loanStatus(s, clash)).toBe("declined");
    expect(await loanStatus(s, later)).toBe("pending");
  });

  test("approving dates that overlap an approved loan is rejected", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const first = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-12" });
    // Inserted directly: request() would already refuse it, but approve() must check on its own too.
    const second = await s.t.run((ctx) =>
      ctx.db.insert("loans", {
        toolId, ownerId: s.ids.alice, borrowerId: s.ids.ada, startDate: "2026-12-11", endDate: "2026-12-13", status: "pending",
      }),
    );
    await s.t.run((ctx) => ctx.db.patch(first, { status: "approved" }));
    await expect(s.as.alice.mutation(api.loans.approve, { loanId: second })).rejects.toThrow("overlap");
    expect(await loanStatus(s, second)).toBe("pending");
  });
});

describe("(9) each status change writes exactly one outbox row of the right type", () => {
  test("request, cancel, approve, decline, markReturned", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");

    const a = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    expect(await outboxRows(s)).toEqual([{ type: "loan.requested", loanId: a, status: "pending" }]);

    await s.as.bob.mutation(api.loans.cancel, { loanId: a });
    expect((await outboxRows(s)).slice(1)).toEqual([{ type: "loan.cancelled", loanId: a, status: "pending" }]);

    const b = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.decline, { loanId: b });
    expect((await outboxRows(s)).slice(2).map((r) => [r.type, r.loanId])).toEqual([
      ["loan.requested", b],
      ["loan.declined", b],
    ]);

    const c = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.approve, { loanId: c });
    await s.as.alice.mutation(api.loans.markReturned, { loanId: c });
    expect((await outboxRows(s)).slice(4).map((r) => [r.type, r.loanId])).toEqual([
      ["loan.requested", c],
      ["loan.approved", c],
      ["loan.returned", c],
    ]);
  });

  test("approve with auto-decline: one approved + one declined per auto-declined request", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const winner = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-12" });
    const clash = await s.as.ada.mutation(api.loans.request, { toolId, startDate: "2026-12-11", endDate: "2026-12-13" });
    await s.as.alice.mutation(api.loans.approve, { loanId: winner });
    expect((await outboxRows(s)).slice(2).map((r) => [r.type, r.loanId])).toEqual([
      ["loan.approved", winner],
      ["loan.declined", clash],
    ]);
  });

  test("failed actions write no outbox row", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const a = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await expect(s.as.bob.mutation(api.loans.approve, { loanId: a })).rejects.toThrow();
    await expect(s.as.alice.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" })).rejects.toThrow();
    expect(await outboxRows(s)).toHaveLength(1);
  });

  test("each outbox row has a unique eventId", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const a = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.approve, { loanId: a });
    const ids = (await s.t.run((ctx) => ctx.db.query("outbox").collect())).map((r) => r.eventId);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("(11) cancel only by the borrower, only when pending", () => {
  test("owner and strangers can't cancel; borrower can", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await expect(s.as.alice.mutation(api.loans.cancel, { loanId })).rejects.toThrow("FORBIDDEN");
    await expect(s.as.ada.mutation(api.loans.cancel, { loanId })).rejects.toThrow("FORBIDDEN");
    await s.as.bob.mutation(api.loans.cancel, { loanId });
    expect(await loanStatus(s, loanId)).toBe("cancelled");
  });

  test("borrower can't cancel once approved", async () => {
    const s = await setup();
    const toolId = await addTool(s, "alice");
    const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.approve, { loanId });
    await expect(s.as.bob.mutation(api.loans.cancel, { loanId })).rejects.toThrow("Only pending");
    expect(await loanStatus(s, loanId)).toBe("approved");
  });
});
