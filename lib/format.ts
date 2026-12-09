// Display helpers shared by the pages. Labels come from convex/lib/validators.ts (one source of truth).
import { ConvexError } from "convex/values";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/convex/lib/validators";
import type { Category, Condition } from "@/convex/lib/validators";

export { CATEGORY_LABELS, CONDITION_LABELS, LOAN_STATUS_LABELS } from "@/convex/lib/validators";
export const categoryLabel = (c: Category) => CATEGORY_LABELS[c];
export const conditionLabel = (c: Condition) => CONDITION_LABELS[c];

/** "2026-12-12" → "12 Dec 2026" (dates are UTC calendar days, so format in UTC). */
export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatRange(startDate: string, endDate: string): string {
  return startDate === endDate ? formatDate(startDate) : `${formatDate(startDate)} – ${formatDate(endDate)}`;
}

export type Availability =
  | { status: "available" }
  | { status: "on_loan"; until: string }
  | { status: "booked"; from: string };

export function availabilityLabel(a: Availability): string {
  if (a.status === "on_loan") return `On loan until ${formatDate(a.until)}`;
  if (a.status === "booked") return `Booked from ${formatDate(a.from)}`;
  return "Available";
}

/** "just now", "5 minutes ago", "2 days ago". */
export function timeAgo(ms: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 60) return "just now";
  const units: Array<[number, string]> = [
    [60 * 60 * 24, "day"],
    [60 * 60, "hour"],
    [60, "minute"],
  ];
  for (const [size, name] of units) {
    const n = Math.floor(seconds / size);
    if (n >= 1) return `${n} ${name}${n === 1 ? "" : "s"} ago`;
  }
  return "just now";
}

/** The message to show for a failed Convex call: our ConvexError text, or a generic fallback. */
export function errorMessage(err: unknown): string {
  if (err instanceof ConvexError) {
    if (err.data === "UNAUTHENTICATED") return "Please sign in again.";
    if (err.data === "FORBIDDEN") return "You are not allowed to do that.";
    if (typeof err.data === "string") return err.data;
  }
  return "Something went wrong. Please try again.";
}
