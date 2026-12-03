import { describe, expect, it } from "vitest";

import { januaryOf, searchForTab, yearText } from "./view-search";

const now = "2026-12" as const;

describe("searchForTab", () => {
  it("opens the month's year when going from Month to Year", () => {
    expect(searchForTab({ tab: "month", month: "2027-12" }, "year", now)).toEqual({
      tab: "year",
      month: "2027-12",
      year: 2027,
    });
    // The Month tab is the default one.
    expect(searchForTab({ month: "2025-03", year: 2030 }, "year", now)).toEqual({
      tab: "year",
      month: "2025-03",
      year: 2025,
    });
  });

  it("opens the same month in the year chosen when going from Year to Month", () => {
    expect(searchForTab({ tab: "year", month: "2027-12", year: 2025 }, "month", now)).toEqual({
      tab: "month",
      month: "2025-12",
      year: 2025,
    });
    // No month is the current month, in the year chosen.
    expect(searchForTab({ tab: "year", year: 2024 }, "month", now)).toEqual({
      tab: "month",
      month: "2024-12",
      year: 2024,
    });
  });

  it("leaves out the current month and year", () => {
    expect(searchForTab({ tab: "year", month: "2027-12" }, "month", now)).toEqual({
      tab: "month",
    });
    expect(searchForTab({}, "year", now)).toEqual({ tab: "year" });
  });

  it("keeps the month and year going to and from Plans", () => {
    expect(searchForTab({ tab: "month", month: "2027-05" }, "plans", now)).toEqual({
      tab: "plans",
      month: "2027-05",
    });
    expect(searchForTab({ tab: "plans", month: "2027-05", year: 2025 }, "year", now)).toEqual({
      tab: "year",
      month: "2027-05",
      year: 2025,
    });
  });
});

describe("yearText and januaryOf", () => {
  it("write a year with four digits", () => {
    expect(yearText(2027)).toBe("2027");
    expect(yearText(99)).toBe("0099");
    expect(januaryOf(2027)).toBe("2027-01");
  });
});
