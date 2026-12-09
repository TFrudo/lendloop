// Pure loan rules (PLAN.md §2.6). No database access: easy to unit-test and reuse.

import { daysBetween } from "./dates";
import type { LoanStatus } from "./validators";

/** Longest loan, counting both the first and the last day. */
export const MAX_LOAN_DAYS = 14;

export type DateRange = { startDate: string; endDate: string };

/** Two inclusive date ranges overlap if each starts on or before the other ends. */
export function overlaps(a: DateRange, b: DateRange): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** Number of days in an inclusive range ("2026-12-10".."2026-12-10" = 1). */
export function loanLengthDays(range: DateRange): number {
  return daysBetween(range.startDate, range.endDate) + 1;
}

/** Approved and past its end date, i.e. the tool should have been back already. */
export function isOverdue(loan: DateRange & { status: LoanStatus }, today: string): boolean {
  return loan.status === "approved" && loan.endDate < today;
}

export type Availability =
  | { status: "available" }
  | { status: "on_loan"; until: string } // label: "On loan until <until>"
  | { status: "booked"; from: string }; // label: "Booked from <from>" (free today)

/**
 * Availability of one tool today, from its loans. Only approved loans count:
 * pending requests don't block anyone until the owner approves one.
 * An overdue loan still counts as "on loan" (the tool isn't back yet).
 */
export function availabilityFor(loans: Array<DateRange & { status: LoanStatus }>, today: string): Availability {
  const approved = loans.filter((l) => l.status === "approved");

  const current = approved.filter((l) => l.startDate <= today);
  if (current.length > 0) {
    const until = current.map((l) => l.endDate).sort().at(-1)!;
    return { status: "on_loan", until };
  }

  const next = approved.map((l) => l.startDate).sort()[0];
  return next ? { status: "booked", from: next } : { status: "available" };
}
