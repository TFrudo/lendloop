import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "./_generated/dataModel";
import { sign } from "./lib/hmac";
import type { LoanStatus } from "./lib/validators";
import { addTool, setup, TODAY, type Setup } from "./test.helpers";

const SECRET = "n8n-to-convex-test-secret";
const OVERDUE = "/n8n/overdue-loans";
const EVENTS = "/n8n/automation-events";

beforeEach(() => {
  process.env.HMAC_SECRET_N8N_TO_CONVEX = SECRET;
});
afterEach(() => {
  delete process.env.HMAC_SECRET_N8N_TO_CONVEX;
  vi.useRealTimers();
});

const now = () => String(Math.floor(Date.now() / 1000));

async function getOverdue(s: Setup, opts: { secret?: string; ts?: string } = {}) {
  const ts = opts.ts ?? now();
  const signature = await sign(opts.secret ?? SECRET, ts, "GET", OVERDUE, "");
  return await s.t.fetch(OVERDUE, {
    method: "GET",
    headers: { "X-LendLoop-Timestamp": ts, "X-LendLoop-Signature": signature },
  });
}

async function writeBack(s: Setup, body: Record<string, unknown>) {
  const raw = JSON.stringify(body);
  const ts = now();
  return await s.t.fetch(EVENTS, {
    method: "POST",
    headers: { "X-LendLoop-Timestamp": ts, "X-LendLoop-Signature": await sign(SECRET, ts, "POST", EVENTS, raw) },
    body: raw,
  });
}

/** A loan of alice's tool to bob, inserted directly (requests can't start in the past). */
async function insertLoan(s: Setup, startDate: string, endDate: string, status: LoanStatus, name = "Cordless drill") {
  const toolId = await addTool(s, "alice", name);
  return await s.t.run((ctx) =>
    ctx.db.insert("loans", { toolId, ownerId: s.ids.alice, borrowerId: s.ids.bob, startDate, endDate, status }),
  );
}

const reminder = (loanId: Id<"loans">, date = TODAY, status = "sent") => ({
  idempotencyKey: `overdue:${loanId}:${date}`,
  loanId,
  kind: "overdue_reminder",
  status,
  workflow: "Overdue reminders",
  executionId: "7",
  detail: null,
});

async function listedIds(s: Setup) {
  const res = await getOverdue(s);
  expect(res.status).toBe(200);
  const body = await res.json();
  return (body.loans as Array<{ loanId: string }>).map((l) => l.loanId);
}

describe("GET /n8n/overdue-loans", () => {
  test("bad signature, wrong secret or stale timestamp → 401", async () => {
    const s = await setup();
    await insertLoan(s, "2026-12-01", "2026-12-05", "approved");
    expect((await getOverdue(s, { secret: "wrong" })).status).toBe(401);
    expect((await getOverdue(s, { ts: String(Math.floor(Date.now() / 1000) - 301) })).status).toBe(401);
    expect((await s.t.fetch(OVERDUE, { method: "GET" })).status).toBe(401);
  });

  test("lists approved loans past their end date, with only what the email needs", async () => {
    const s = await setup();
    const overdue = await insertLoan(s, "2026-12-01", "2026-12-05", "approved");
    await insertLoan(s, "2026-12-01", TODAY, "approved", "Ends today"); // due today: not overdue yet
    await insertLoan(s, "2026-12-01", "2026-12-05", "returned", "Returned");
    await insertLoan(s, "2026-12-01", "2026-12-05", "pending", "Pending");
    const res = await getOverdue(s);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      date: TODAY,
      loans: [
        {
          loanId: overdue,
          toolName: "Cordless drill",
          endDate: "2026-12-05",
          daysOverdue: 4,
          borrower: { firstName: "Bob", email: "bob@example.test" },
        },
      ],
    });
  });

  test("excludes loans reminded today; a failed or yesterday's reminder does not exclude", async () => {
    const s = await setup();
    const a = await insertLoan(s, "2026-12-01", "2026-12-05", "approved", "Drill A");
    const b = await insertLoan(s, "2026-12-01", "2026-12-05", "approved", "Drill B");
    const c = await insertLoan(s, "2026-12-01", "2026-12-05", "approved", "Drill C");
    expect(await listedIds(s)).toEqual(expect.arrayContaining([a, b, c]));

    expect((await writeBack(s, reminder(a))).status).toBe(201);
    expect((await writeBack(s, { ...reminder(b), idempotencyKey: `overdue:${b}:${TODAY}:failed:7`, status: "failed" })).status).toBe(201);
    expect((await writeBack(s, reminder(c, "2026-12-08"))).status).toBe(201);

    const ids = await listedIds(s);
    expect(ids).not.toContain(a);
    expect(ids).toEqual(expect.arrayContaining([b, c]));

    // Next day, loan a is due a reminder again.
    vi.setSystemTime(new Date("2026-12-10T08:00:00Z"));
    expect(await listedIds(s)).toContain(a);
  });

  test("the same reminder recorded twice → one row", async () => {
    const s = await setup();
    const a = await insertLoan(s, "2026-12-01", "2026-12-05", "approved");
    expect((await writeBack(s, reminder(a))).status).toBe(201);
    expect((await writeBack(s, reminder(a))).status).toBe(200);
    const rows = await s.t.run((ctx) => ctx.db.query("automationEvents").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "overdue_reminder", status: "sent", loanId: a });
  });
});
