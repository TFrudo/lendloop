import { describe, expect, test } from "vitest";
import { availabilityFor, isOverdue, loanLengthDays, overlaps } from "./rules";

const r = (startDate: string, endDate: string) => ({ startDate, endDate });

describe("overlaps (inclusive ranges)", () => {
  test("shared day counts as overlap", () => {
    expect(overlaps(r("2026-12-10", "2026-12-12"), r("2026-12-12", "2026-12-14"))).toBe(true);
  });
  test("containment overlaps, both ways", () => {
    expect(overlaps(r("2026-12-10", "2026-12-20"), r("2026-12-12", "2026-12-13"))).toBe(true);
    expect(overlaps(r("2026-12-12", "2026-12-13"), r("2026-12-10", "2026-12-20"))).toBe(true);
  });
  test("back-to-back days do not overlap", () => {
    expect(overlaps(r("2026-12-10", "2026-12-11"), r("2026-12-12", "2026-12-14"))).toBe(false);
    expect(overlaps(r("2026-12-12", "2026-12-14"), r("2026-12-10", "2026-12-11"))).toBe(false);
  });
});

describe("loanLengthDays / isOverdue", () => {
  test("length counts first and last day", () => {
    expect(loanLengthDays(r("2026-12-10", "2026-12-10"))).toBe(1);
    expect(loanLengthDays(r("2026-12-10", "2026-12-23"))).toBe(14);
  });
  test("only approved loans past their end date are overdue", () => {
    expect(isOverdue({ ...r("2026-12-01", "2026-12-08"), status: "approved" }, "2026-12-09")).toBe(true);
    expect(isOverdue({ ...r("2026-12-01", "2026-12-09"), status: "approved" }, "2026-12-09")).toBe(false);
    expect(isOverdue({ ...r("2026-12-01", "2026-12-08"), status: "returned" }, "2026-12-09")).toBe(false);
    expect(isOverdue({ ...r("2026-12-01", "2026-12-08"), status: "pending" }, "2026-12-09")).toBe(false);
  });
});

describe("availabilityFor", () => {
  const today = "2026-12-09";

  test("no loans → available", () => {
    expect(availabilityFor([], today)).toEqual({ status: "available" });
  });
  test("pending, declined, cancelled and returned loans don't block", () => {
    const loans = (["pending", "declined", "cancelled", "returned"] as const).map((status) => ({
      ...r("2026-12-08", "2026-12-10"),
      status,
    }));
    expect(availabilityFor(loans, today)).toEqual({ status: "available" });
  });
  test("approved loan covering today → on loan until its end", () => {
    expect(availabilityFor([{ ...r("2026-12-09", "2026-12-11"), status: "approved" }], today)).toEqual({
      status: "on_loan",
      until: "2026-12-11",
    });
  });
  test("overdue approved loan still counts as on loan", () => {
    expect(availabilityFor([{ ...r("2026-12-01", "2026-12-05"), status: "approved" }], today)).toEqual({
      status: "on_loan",
      until: "2026-12-05",
    });
  });
  test("only future approved loans → booked from the earliest start", () => {
    const loans = [
      { ...r("2026-12-20", "2026-12-21"), status: "approved" as const },
      { ...r("2026-12-12", "2026-12-13"), status: "approved" as const },
    ];
    expect(availabilityFor(loans, today)).toEqual({ status: "booked", from: "2026-12-12" });
  });
  test("on loan wins over a later booking", () => {
    const loans = [
      { ...r("2026-12-08", "2026-12-10"), status: "approved" as const },
      { ...r("2026-12-12", "2026-12-13"), status: "approved" as const },
    ];
    expect(availabilityFor(loans, today)).toEqual({ status: "on_loan", until: "2026-12-10" });
  });
});
