import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { adminQuery } from "./lib/auth";
import { role } from "./lib/validators";

/**
 * Make an existing user admin. Internal = callable only from the CLI/dashboard, never from a browser:
 *   npx convex run admin:grant '{"email":"someone@example.com"}'
 * There is deliberately no UI path to become admin.
 */
export const grant = internalMutation({
  args: { email: v.string() },
  returns: v.object({ userId: v.id("users"), role }),
  handler: async (ctx, { email }) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email.trim().toLowerCase()))
      .unique();
    if (!user) throw new ConvexError("No user with that email. Sign in to the app once first.");
    if (user.role !== "admin") await ctx.db.patch(user._id, { role: "admin" });
    return { userId: user._id, role: "admin" as const };
  },
});

/** Admin → Users tab: everyone, for the Trusted Lender switch. */
export const users = adminQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      firstName: v.string(),
      email: v.string(),
      role,
      trustedLender: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const rows = await ctx.db.query("users").take(500);
    return rows.map(({ _id, firstName, email, role, trustedLender }) => ({ _id, firstName, email, role, trustedLender }));
  },
});
