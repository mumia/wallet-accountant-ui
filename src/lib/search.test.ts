import { describe, expect, it } from "vitest";

import { bookingMonthSearch, budgetsSearch } from "./search";

describe("booking_month", () => {
  it.each(["2026-03", "2026-12", "all"])("keeps %s", (month) => {
    expect(bookingMonthSearch.parse({ booking_month: month })).toEqual({ booking_month: month });
  });

  it.each(["2026-13", "2026-3", "March", ""])("drops %j", (month) => {
    expect(bookingMonthSearch.parse({ booking_month: month })).toEqual({});
  });
});

describe("the Budgets page's view", () => {
  it("keeps a tab, a month and a year", () => {
    expect(budgetsSearch.parse({ tab: "year", month: "2026-11", year: 2026 })).toEqual({
      tab: "year",
      month: "2026-11",
      year: 2026,
    });
  });

  it.each([
    { tab: "week" },
    { month: "2026-13" },
    { year: 20261 },
    { year: 2026.5 },
    { year: "soon" },
  ])("drops %j", (search) => {
    expect(budgetsSearch.parse(search)).toEqual({});
  });
});
