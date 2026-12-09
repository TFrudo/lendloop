import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { sign } from "./lib/hmac";
import { addTool, setup, type Setup } from "./test.helpers";

const SECRET = "n8n-to-convex-test-secret";
const PATH = "/n8n/automation-events";

beforeEach(() => {
  process.env.HMAC_SECRET_N8N_TO_CONVEX = SECRET;
});
afterEach(() => {
  delete process.env.HMAC_SECRET_N8N_TO_CONVEX;
  vi.useRealTimers();
});

async function post(s: Setup, body: unknown, opts: { secret?: string; ts?: number } = {}) {
  const raw = JSON.stringify(body);
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const signature = await sign(opts.secret ?? SECRET, ts, "POST", PATH, raw);
  return await s.t.fetch(PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-LendLoop-Timestamp": ts, "X-LendLoop-Signature": signature },
    body: raw,
  });
}

async function loan(s: Setup) {
  const toolId = await addTool(s, "alice");
  return await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
}

const event = (loanId: string) => ({
  idempotencyKey: `notify:evt-1`,
  loanId,
  kind: "request_notification",
  status: "sent",
  workflow: "Loan events → notify",
  executionId: "42",
  detail: null,
});

describe("POST /n8n/automation-events", () => {
  test("bad signature, wrong secret or stale timestamp → 401, nothing written", async () => {
    const s = await setup();
    const loanId = await loan(s);
    expect((await post(s, event(loanId), { secret: "wrong" })).status).toBe(401);
    expect((await post(s, event(loanId), { ts: Math.floor(Date.now() / 1000) - 301 })).status).toBe(401);
    const unsigned = await s.t.fetch(PATH, { method: "POST", body: JSON.stringify(event(loanId)) });
    expect(unsigned.status).toBe(401);
    expect(await s.t.run((ctx) => ctx.db.query("automationEvents").collect())).toHaveLength(0);
  });

  test("same idempotencyKey twice → 201 created, then 200 duplicate; one row", async () => {
    const s = await setup();
    const loanId = await loan(s);
    const first = await post(s, event(loanId));
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ result: "created" });
    const second = await post(s, event(loanId));
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ result: "duplicate" });
    expect(await s.t.run((ctx) => ctx.db.query("automationEvents").collect())).toHaveLength(1);
  });

  test("the event shows as the loan's latest activity (N7)", async () => {
    const s = await setup();
    const loanId = await loan(s);
    await post(s, event(loanId));
    const [mine] = await s.as.bob.query(api.loans.myRequests, {});
    expect(mine.lastAutomation).toMatchObject({ kind: "request_notification", status: "sent" });
  });

  test("bad body → 400 (bad JSON, unknown kind, missing fields, unknown loanId)", async () => {
    const s = await setup();
    const loanId = await loan(s);
    const raw = "not json";
    const ts = String(Math.floor(Date.now() / 1000));
    const badJson = await s.t.fetch(PATH, {
      method: "POST",
      headers: { "X-LendLoop-Timestamp": ts, "X-LendLoop-Signature": await sign(SECRET, ts, "POST", PATH, raw) },
      body: raw,
    });
    expect(badJson.status).toBe(400);
    expect((await post(s, { ...event(loanId), kind: "hack" })).status).toBe(400);
    expect((await post(s, { idempotencyKey: "x" })).status).toBe(400);
    expect((await post(s, { ...event("not-a-loan-id"), idempotencyKey: "notify:evt-2" })).status).toBe(400);
    expect(await s.t.run((ctx) => ctx.db.query("automationEvents").collect())).toHaveLength(0);
  });

  test("detail is capped at 200 chars", async () => {
    const s = await setup();
    const loanId = await loan(s);
    await post(s, { ...event(loanId), status: "failed", detail: "x".repeat(500) });
    const [row] = await s.t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(row.detail).toHaveLength(200);
  });
});
