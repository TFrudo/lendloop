import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";

const alice = { subject: "user_alice", issuer: "https://clerk.test", givenName: "Alice", email: "Alice@Example.test" };
const bob = { subject: "user_bob", issuer: "https://clerk.test", givenName: "Bob", email: "bob@example.test" };

describe("permission wrappers (convex/lib/auth.ts)", () => {
  test("userQuery throws UNAUTHENTICATED when signed out", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.users.me, {})).rejects.toThrow("UNAUTHENTICATED");
  });

  test("userQuery throws UNAUTHENTICATED when signed in but no users row yet", async () => {
    const t = convexTest(schema, modules);
    await expect(t.withIdentity(alice).query(api.users.me, {})).rejects.toThrow("UNAUTHENTICATED");
  });

  test("userQuery injects ctx.user = the caller's own row", async () => {
    const t = convexTest(schema, modules);
    const asAlice = t.withIdentity(alice);
    const id = await asAlice.mutation(api.users.store, {});
    const me = await asAlice.query(api.users.me, {});
    expect(me).toEqual({ _id: id, firstName: "Alice", email: "alice@example.test", role: "user", trustedLender: false });
  });

  test("adminQuery throws FORBIDDEN for a normal user", async () => {
    const t = convexTest(schema, modules);
    const asBob = t.withIdentity(bob);
    await asBob.mutation(api.users.store, {});
    await expect(asBob.query(api.admin.users, {})).rejects.toThrow("FORBIDDEN");
  });

  test("adminQuery throws UNAUTHENTICATED when signed out", async () => {
    const t = convexTest(schema, modules);
    await expect(t.query(api.admin.users, {})).rejects.toThrow("UNAUTHENTICATED");
  });

  test("adminQuery works for an admin and injects ctx.user", async () => {
    const t = convexTest(schema, modules);
    const asAlice = t.withIdentity(alice);
    await asAlice.mutation(api.users.store, {});
    await t.withIdentity(bob).mutation(api.users.store, {});
    await t.mutation(internal.admin.grant, { email: "alice@example.test" });
    const rows = await asAlice.query(api.admin.users, {});
    expect(rows.map((u) => u.firstName).sort()).toEqual(["Alice", "Bob"]);
  });
});

describe("users.store", () => {
  test("requires sign-in", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(api.users.store, {})).rejects.toThrow("UNAUTHENTICATED");
  });

  test("is idempotent and never changes the role", async () => {
    const t = convexTest(schema, modules);
    const asAlice = t.withIdentity(alice);
    const first = await asAlice.mutation(api.users.store, {});
    await t.mutation(internal.admin.grant, { email: "alice@example.test" });
    const second = await asAlice.mutation(api.users.store, {});
    expect(second).toBe(first);
    const rows = await t.run((ctx) => ctx.db.query("users").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe("admin");
  });
});

describe("admin.grant", () => {
  test("is internal: not part of the public API (checked by `npm run typecheck`)", () => {
    // @ts-expect-error admin.grant is an internalMutation, so the browser-facing `api` has no such function.
    void api.admin.grant;
    expect(internal.admin.grant).toBeDefined();
  });

  test("rejects an unknown email", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(internal.admin.grant, { email: "nobody@example.test" })).rejects.toThrow("No user");
  });
});
