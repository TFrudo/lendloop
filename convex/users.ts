import { ConvexError, v } from "convex/values";
import { mutation } from "./_generated/server";
import { UNAUTHENTICATED, userQuery } from "./lib/auth";
import { role } from "./lib/validators";

/**
 * Create or refresh the caller's users row from their Clerk identity.
 * Called once by the client after sign-in (useStoreUser). Never sets or changes the role:
 * new users are "user"; admin is granted only via the admin:grant CLI mutation.
 */
export const store = mutation({
  args: {},
  returns: v.id("users"),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError(UNAUTHENTICATED);

    const firstName = (identity.givenName ?? identity.name?.split(" ")[0] ?? "").trim().slice(0, 50) || "Neighbour";
    const email = (identity.email ?? "").trim().toLowerCase();

    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    if (existing) {
      if (existing.firstName !== firstName || existing.email !== email) {
        await ctx.db.patch(existing._id, { firstName, email });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      firstName,
      email,
      role: "user",
      trustedLender: false,
    });
  },
});

/** The caller's own profile, including role (the UI uses it to show/hide admin links). */
export const me = userQuery({
  args: {},
  returns: v.object({
    _id: v.id("users"),
    firstName: v.string(),
    email: v.string(),
    role,
    trustedLender: v.boolean(),
  }),
  handler: async (ctx) => {
    const { _id, firstName, email, role, trustedLender } = ctx.user;
    return { _id, firstName, email, role, trustedLender };
  },
});
