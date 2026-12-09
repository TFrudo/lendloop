import { ConvexError, v } from "convex/values";
import { FORBIDDEN, publicQuery, userMutation, userQuery } from "./lib/auth";
import { todayUTC } from "./lib/dates";
import { cleanToolText, getActiveTool, softDeleteTool, toolAvailability } from "./lib/tools";
import { availability, category, condition } from "./lib/validators";

const PAGE = 500; // demo-sized cap; PRODUCTION.md: paginate

/**
 * Public page: tools free today. Name + category ONLY — the return validator
 * guarantees no owner details (or anything else) can leak to signed-out visitors.
 */
export const listPublic = publicQuery({
  args: {},
  returns: v.array(v.object({ _id: v.id("tools"), name: v.string(), category })),
  handler: async (ctx) => {
    const today = todayUTC();
    const tools = await ctx.db.query("tools").order("desc").take(PAGE);
    const result = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const avail = await toolAvailability(ctx, tool._id, today);
      if (avail.status === "on_loan") continue;
      result.push({ _id: tool._id, name: tool.name, category: tool.category });
    }
    return result;
  },
});

const toolCard = v.object({
  _id: v.id("tools"),
  name: v.string(),
  category,
  condition,
  description: v.string(),
  ownerFirstName: v.string(), // first name only: no email, no ids of other users
  ownerTrustedLender: v.boolean(),
  isMine: v.boolean(),
  availability,
});

/** Browse page: all active tools with availability, optionally one category. */
export const list = userQuery({
  args: { category: v.optional(category) },
  returns: v.array(toolCard),
  handler: async (ctx, args) => {
    const today = todayUTC();
    const tools = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .take(PAGE)
      : await ctx.db.query("tools").order("desc").take(PAGE);

    const result = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const owner = await ctx.db.get(tool.ownerId);
      result.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        ownerFirstName: owner?.firstName ?? "Unknown",
        ownerTrustedLender: owner?.trustedLender ?? false,
        isMine: tool.ownerId === ctx.user._id,
        availability: await toolAvailability(ctx, tool._id, today),
      });
    }
    return result;
  },
});

/** "My listings": the caller's own active tools. */
export const mine = userQuery({
  args: {},
  returns: v.array(
    v.object({ _id: v.id("tools"), name: v.string(), category, condition, description: v.string(), availability }),
  ),
  handler: async (ctx) => {
    const today = todayUTC();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", ctx.user._id))
      .order("desc")
      .take(PAGE);
    const result = [];
    for (const tool of tools) {
      if (tool.removedAt !== undefined) continue;
      const { _id, name, category, condition, description } = tool;
      result.push({ _id, name, category, condition, description, availability: await toolAvailability(ctx, _id, today) });
    }
    return result;
  },
});

const toolFields = { name: v.string(), category, condition, description: v.string() };

export const create = userMutation({
  args: toolFields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const { name, description } = cleanToolText(args);
    return await ctx.db.insert("tools", {
      ownerId: ctx.user._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
    });
  },
});

/** Owner only. */
export const update = userMutation({
  args: { toolId: v.id("tools"), ...toolFields },
  returns: v.null(),
  handler: async (ctx, args) => {
    const tool = await getActiveTool(ctx, args.toolId);
    if (tool.ownerId !== ctx.user._id) throw new ConvexError(FORBIDDEN);
    const { name, description } = cleanToolText(args);
    await ctx.db.patch(tool._id, { name, description, category: args.category, condition: args.condition });
    return null;
  },
});

/** Owner or admin. Soft delete (audit trail); see softDeleteTool for the rules. */
export const remove = userMutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const tool = await getActiveTool(ctx, toolId);
    if (tool.ownerId !== ctx.user._id && ctx.user.role !== "admin") throw new ConvexError(FORBIDDEN);
    await softDeleteTool(ctx, tool, ctx.user._id);
    return null;
  },
});
