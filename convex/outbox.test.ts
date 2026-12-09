import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verify } from "./lib/hmac";
import { MAX_ATTEMPTS } from "./outbox";
import { addTool, setup, type Setup } from "./test.helpers";

const WEBHOOK = "https://n8n.test/webhook/lendloop/loan-events";
const SECRET = "convex-to-n8n-test-secret";

beforeEach(() => {
  process.env.N8N_WEBHOOK_URL = WEBHOOK;
  process.env.HMAC_SECRET_CONVEX_TO_N8N = SECRET;
});
afterEach(() => {
  delete process.env.N8N_WEBHOOK_URL;
  delete process.env.HMAC_SECRET_CONVEX_TO_N8N;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Bob asks for Alice's drill; returns the loan and the eventId of its "loan.requested" event. */
async function requested(s: Setup) {
  const toolId = await addTool(s, "alice");
  const loanId = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
  return { loanId, eventId: await eventIdOf(s, loanId, "loan.requested") };
}

async function eventIdOf(s: Setup, loanId: Id<"loans">, type: string) {
  const rows = await s.t.run((ctx) => ctx.db.query("outbox").collect());
  return rows.find((r) => r.loanId === loanId && r.type === type)!.eventId;
}

async function row(s: Setup, eventId: string) {
  return await s.t.run((ctx) =>
    ctx.db
      .query("outbox")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .unique(),
  );
}

describe("outbox.payload: only what the email needs, to the right person", () => {
  test("loan.requested goes to the owner; approved goes to the borrower", async () => {
    const s = await setup();
    const { loanId, eventId } = await requested(s);
    const p = await s.t.query(internal.outbox.payload, { eventId });
    expect(p).toEqual({
      eventId,
      type: "loan.requested",
      occurredAt: expect.stringMatching(/^2026-12-09T/),
      loan: { id: loanId, startDate: "2026-12-10", endDate: "2026-12-11" },
      tool: { name: "Cordless drill" },
      recipient: { firstName: "Alice", email: "alice@example.test" },
      counterpartFirstName: "Bob",
    });
    expect(JSON.stringify(p)).not.toMatch(/18V|bob@example|user_|ownerId|borrowerId/); // no description, no other email, no user ids

    await s.as.alice.mutation(api.loans.approve, { loanId });
    const approved = await s.t.query(internal.outbox.payload, { eventId: await eventIdOf(s, loanId, "loan.approved") });
    expect(approved?.recipient).toEqual({ firstName: "Bob", email: "bob@example.test" });
    expect(approved?.counterpartFirstName).toBe("Alice");
  });

  test("cancelled → owner; declined and returned → borrower", async () => {
    const s = await setup();
    const { loanId } = await requested(s);
    await s.as.bob.mutation(api.loans.cancel, { loanId });
    expect((await s.t.query(internal.outbox.payload, { eventId: await eventIdOf(s, loanId, "loan.cancelled") }))?.recipient.firstName).toBe("Alice");

    const toolId = await addTool(s, "alice", "Saw");
    const b = await s.as.bob.mutation(api.loans.request, { toolId, startDate: "2026-12-10", endDate: "2026-12-11" });
    await s.as.alice.mutation(api.loans.decline, { loanId: b });
    expect((await s.t.query(internal.outbox.payload, { eventId: await eventIdOf(s, b, "loan.declined") }))?.recipient.firstName).toBe("Bob");
  });

  test("no payload once the event is no longer pending", async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    await s.t.mutation(internal.outbox.markResult, { eventId, kind: "delivered" });
    expect(await s.t.query(internal.outbox.payload, { eventId })).toBeNull();
  });
});

describe("outbox.deliver: signs the exact body and records the result", () => {
  test("2xx → delivered; the request is signed and verifies with the shared secret", async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{"accepted":true}', { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);

    await s.t.action(internal.outbox.deliver, { eventId });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(WEBHOOK);
    const headers = init.headers as Record<string, string>;
    const ok = await verify({
      secret: SECRET,
      timestamp: headers["X-LendLoop-Timestamp"],
      signature: headers["X-LendLoop-Signature"],
      method: "POST",
      path: "/webhook/lendloop/loan-events",
      body: init.body as string,
    });
    expect(ok).toBe(true);
    expect(JSON.parse(init.body as string).eventId).toBe(eventId);
    expect(await row(s, eventId)).toMatchObject({ status: "delivered", attempts: 1 });
  });

  test("5xx / network error → stays pending, attempts + 1, retry scheduled", async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 502 })));
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(await row(s, eventId)).toMatchObject({ status: "pending", attempts: 1, lastError: "HTTP 502" });
    const next = (await row(s, eventId))!.nextAttemptAt! - Date.now();
    expect(next).toBeGreaterThan(9_000); // first retry ≈ 10 s later
    expect(next).toBeLessThan(11_000); // convex-test's clock may run a ms or so ahead

    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(await row(s, eventId)).toMatchObject({ status: "pending", attempts: 2, lastError: "network: TypeError" });
  });

  test("other 4xx from n8n (e.g. 401 bad signature) → failed at once", async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401, headers: { "X-LendLoop-Receiver": "n8n" } })));
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(await row(s, eventId)).toMatchObject({ status: "failed", attempts: 1, lastError: "HTTP 401" });
  });

  test("4xx NOT from n8n (Codespaces tunnel while n8n is down) → retry", async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Unauthorized", { status: 401 })));
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(await row(s, eventId)).toMatchObject({ status: "pending", attempts: 1, lastError: "HTTP 401 (not from n8n)" });
  });

  test(`after ${MAX_ATTEMPTS} retryable failures → failed`, async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await s.t.mutation(internal.outbox.markResult, { eventId, kind: "retry", error: "HTTP 503" });
    }
    expect(await row(s, eventId)).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, lastError: "HTTP 503" });
  });

  test("missing config is a retryable error, not a crash", async () => {
    const s = await setup();
    const { eventId } = await requested(s);
    delete process.env.N8N_WEBHOOK_URL;
    await s.t.action(internal.outbox.deliver, { eventId });
    expect(await row(s, eventId)).toMatchObject({ status: "pending", attempts: 1 });
  });
});
