// Permission wrappers: the ONE place where "who is calling" is decided.
// Every public Convex function is built from one of these, so auth can't be forgotten.
//
//   publicQuery   → anyone, no user in ctx (public page)
//   userQuery     → signed-in user with a users row; ctx.user injected
//   userMutation  → same, for writes
//   adminQuery    → ctx.user with role "admin", else FORBIDDEN
//   adminMutation → same, for writes
//
// Ownership checks ("is this my tool?") live in the functions themselves, on top of these.

import { ConvexError } from "convex/values";
import { customCtx, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import { mutation, query, type QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";

export const UNAUTHENTICATED = "UNAUTHENTICATED";
export const FORBIDDEN = "FORBIDDEN";

/** The users row of the caller, or null (signed out, or signed in but not stored yet). */
export async function getCurrentUser(ctx: QueryCtx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

async function requireUser(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new ConvexError(UNAUTHENTICATED);
  return user;
}

async function requireAdmin(ctx: QueryCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError(FORBIDDEN);
  return user;
}

/** No auth. Return validators on these functions decide what the public may see. */
export const publicQuery = query;

export const userQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

export const userMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireUser(ctx) })),
);

export const adminQuery = customQuery(
  query,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);

export const adminMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ user: await requireAdmin(ctx) })),
);
