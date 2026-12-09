// Tool helpers shared by tools.ts (owner) and admin.ts (admin).

import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { enqueue } from "../outbox";
import { availabilityFor, type Availability } from "./rules";

export const NAME_MIN = 2;
export const NAME_MAX = 60;
export const DESCRIPTION_MAX = 500;

/** Trim and length-check the editable text fields of a tool. */
export function cleanToolText(input: { name: string; description: string }): { name: string; description: string } {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) {
    throw new ConvexError(`Name must be ${NAME_MIN}–${NAME_MAX} characters.`);
  }
  if (description.length > DESCRIPTION_MAX) {
    throw new ConvexError(`Description must be at most ${DESCRIPTION_MAX} characters.`);
  }
  return { name, description };
}

/** A tool that exists and is not removed, or a "not found" error. */
export async function getActiveTool(ctx: QueryCtx, toolId: Id<"tools">): Promise<Doc<"tools">> {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removedAt !== undefined) throw new ConvexError("Tool not found.");
  return tool;
}

/** Today's availability of one tool (only approved loans matter). */
export async function toolAvailability(ctx: QueryCtx, toolId: Id<"tools">, today: string): Promise<Availability> {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
  return availabilityFor(approved, today);
}

/**
 * Soft-delete a tool (owner or admin; the caller checks who may do it).
 * Blocked while an approved loan is not returned. Open requests are declined and the borrowers told.
 */
export async function softDeleteTool(ctx: MutationCtx, tool: Doc<"tools">, removedBy: Id<"users">): Promise<void> {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "approved"))
    .first();
  if (approved) {
    throw new ConvexError("This tool is lent out or booked. Mark the loan returned (or wait) before removing it.");
  }

  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
    .collect();
  const now = Date.now();
  for (const loan of pending) {
    await ctx.db.patch(loan._id, { status: "declined", decidedAt: now });
    await enqueue(ctx, "loan.declined", loan._id);
  }

  await ctx.db.patch(tool._id, { removedAt: now, removedBy });
}
