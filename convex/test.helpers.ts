// Shared setup for Convex function tests (not a test file itself; never deployed: two dots in the name).
import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";
import { modules } from "./test.setup";

/** Fixed "today" for every loan test: 2026-12-09 (UTC). */
export const TODAY = "2026-12-09";

const identity = (name: string) => ({
  subject: `user_${name.toLowerCase()}`,
  issuer: "https://clerk.test",
  givenName: name,
  email: `${name.toLowerCase()}@example.test`,
});

/**
 * A fresh backend with three users: alice + bob (users) and ada (admin).
 * Fake timers: the clock is pinned to TODAY and scheduled outbox deliveries don't run on their own.
 */
export async function setup() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
  const t = convexTest(schema, modules);
  const as = {
    alice: t.withIdentity(identity("Alice")),
    bob: t.withIdentity(identity("Bob")),
    ada: t.withIdentity(identity("Ada")),
  };
  const ids = {
    alice: await as.alice.mutation(api.users.store, {}),
    bob: await as.bob.mutation(api.users.store, {}),
    ada: await as.ada.mutation(api.users.store, {}),
  };
  await t.mutation(internal.admin.grant, { email: "ada@example.test" });
  return { t, as, ids };
}

export type Setup = Awaited<ReturnType<typeof setup>>;

/** A tool owned by `owner` (default alice). */
export async function addTool(s: Setup, owner: keyof Setup["as"] = "alice", name = "Cordless drill"): Promise<Id<"tools">> {
  return await s.as[owner].mutation(api.tools.create, {
    name,
    category: "power_tools",
    condition: "good",
    description: "18V, two batteries",
  });
}

/** All outbox rows (type + loanId), oldest first. */
export async function outboxRows(s: Setup) {
  const rows = await s.t.run((ctx) => ctx.db.query("outbox").collect());
  return rows.map((r) => ({ type: r.type, loanId: r.loanId, status: r.status }));
}
