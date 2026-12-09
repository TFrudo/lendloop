import { describe, expect, test } from "vitest";
import { daysBetween, isValidISODate, todayUTC } from "./dates";

describe("dates", () => {
  test("todayUTC uses UTC, not local time", () => {
    expect(todayUTC(Date.parse("2026-12-09T23:59:59Z"))).toBe("2026-12-09");
    expect(todayUTC(Date.parse("2026-12-10T00:00:00Z"))).toBe("2026-12-10");
  });

  test("isValidISODate accepts real dates only", () => {
    expect(isValidISODate("2026-12-09")).toBe(true);
    expect(isValidISODate("2028-02-29")).toBe(true); // leap year
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("2026-13-01")).toBe(false);
    expect(isValidISODate("2026-12-9")).toBe(false);
    expect(isValidISODate("2026-12-09T00:00:00Z")).toBe(false);
    expect(isValidISODate("")).toBe(false);
  });

  test("daysBetween counts whole days, across months and years", () => {
    expect(daysBetween("2026-12-09", "2026-12-09")).toBe(0);
    expect(daysBetween("2026-12-09", "2026-12-23")).toBe(14);
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2026-12-10", "2026-12-09")).toBe(-1);
  });
});
