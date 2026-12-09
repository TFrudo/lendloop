// Review fixes R1 + R2 (Phases 5–8 review): every delivery ends in a visible result.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { STALE_AFTER_MS, STALE_ERROR } from "./outbox";
import { addTool, setup, type Setup } from "./test.helpers";

const SECRET = "convex-to-n8n-test-secret";

beforeEach(() => {
  process.env.N8N_WEBHOOK_URL = "https://n8n.test/webhook/lendloop/loan-events";
  process.env.HMAC_SECRET_CONVEX_TO_N8N = SECRET;
});
afterEach(() => {
  delete process.env.N8N_WEBHOOK_URL;
  delete process.env.HMAC_SECRET_CONVEX_TO_N8N;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Bob asks for Alice's tool; returns the loan and its "loan.requested" outbox row id + eventId. */
async function requested(s: Setup, name = "Cordless drill") {
  const toolId = await addTool(s, "alice", name);
  const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
  const row = (await s.t.run((ctx) => ctx.db.query("outbox").collect())).find((r) => r.loanId === loanId)!;
  return { loanId, rowId: row._id, eventId: row.eventId };
}

const get = (s: Setup, id: Id<"outbox">) => s.t.run((ctx) => ctx.db.get(id));

describe("R1: deliver always records a result", () => {
  test("invalid N8N_WEBHOOK_URL → failed at once, nothing sent, visible to admin", async () => {
    const s = await setup();
    const { rowId, eventId } = await requested(s);
    process.env.N8N_WEBHOOK_URL = "not a url";
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await get(s, rowId)).toMatchObject({ status: "failed", attempts: 1, lastError: "N8N_WEBHOOK_URL is not a valid URL" });
    const { outbox } = await s.as.ada.query(api.admin.failedAutomation, {});
    expect(outbox.map((r) => r._id)).toContain(rowId);
  });

  test("sweep marks rows stuck pending > 10 min failed; recent and due-soon rows are left alone", async () => {
    const s = await setup();
    const stale = await requested(s, "Stale drill");
    const staleRetry = await requested(s, "Stale retry");
    await s.t.run((ctx) => ctx.db.patch(staleRetry.rowId, { attempts: 2, nextAttemptAt: Date.now() + 30_000 }));

    vi.setSystemTime(Date.now() + STALE_AFTER_MS + 60_000);
    const fresh = await requested(s, "Fresh drill");
    const dueSoon = await requested(s, "Due soon");
    await s.t.run((ctx) => ctx.db.patch(dueSoon.rowId, { attempts: 3, nextAttemptAt: Date.now() + 120_000 }));

    expect(await s.t.mutation(internal.outbox.sweepStale, {})).toBe(2);
    expect(await get(s, stale.rowId)).toMatchObject({ status: "failed", attempts: 0, lastError: STALE_ERROR });
    expect(await get(s, staleRetry.rowId)).toMatchObject({ status: "failed", attempts: 2, lastError: STALE_ERROR });
    expect(await get(s, fresh.rowId)).toMatchObject({ status: "pending" });
    expect(await get(s, dueSoon.rowId)).toMatchObject({ status: "pending" });
  });
});

describe("R2: data gone → failed, not pending forever", () => {
  test("deleted loan → prepare says gone; deliver marks it failed without sending", async () => {
    const s = await setup();
    const { loanId, rowId, eventId } = await requested(s);
    await s.t.run((ctx) => ctx.db.delete(loanId));
    expect(await s.t.query(internal.outbox.prepare, { eventId })).toEqual({ kind: "gone", error: "loan no longer exists" });
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await get(s, rowId)).toMatchObject({ status: "failed", lastError: "loan no longer exists" });
  });

  test("not pending any more → prepare says skip; deliver leaves the row as it is", async () => {
    const s = await setup();
    const { rowId, eventId } = await requested(s);
    await s.t.run((ctx) => ctx.db.patch(rowId, { status: "delivered", attempts: 1 }));
    expect(await s.t.query(internal.outbox.prepare, { eventId })).toEqual({ kind: "skip" });
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(await get(s, rowId)).toMatchObject({ status: "delivered", attempts: 1 });
  });
});
