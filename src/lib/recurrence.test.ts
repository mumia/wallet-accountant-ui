import { describe, expect, it } from "vitest";

import { firstDates } from "./recurrence";

describe("firstDates", () => {
  it("falls on a shorter month's last day for day 31", () => {
    expect(firstDates({ kind: "MONTHLY", day_of_month: 31 }, "2027-01-15", { count: 4 })).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
  });

  it("takes the start date's day when the MONTHLY day isn't given", () => {
    expect(firstDates({ kind: "MONTHLY", interval: 2 }, "2027-01-25", { count: 3 })).toEqual([
      "2027-01-25",
      "2027-03-25",
      "2027-05-25",
    ]);
  });

  it("repeats every n weeks on the start date's weekday", () => {
    expect(firstDates({ kind: "WEEKLY", interval: 2 }, "2027-03-05", { count: 3 })).toEqual([
      "2027-03-05",
      "2027-03-19",
      "2027-04-02",
    ]);
  });

  it("falls on 28 February in other years for 29 February", () => {
    expect(firstDates({ kind: "YEARLY" }, "2028-02-29", { count: 2 })).toEqual([
      "2028-02-29",
      "2029-02-28",
    ]);
  });

  it("gives one date once", () => {
    expect(firstDates({ kind: "ONCE" }, "2027-03-03", { count: 6 })).toEqual(["2027-03-03"]);
  });

  it("stops at the end date and the count", () => {
    expect(firstDates({ kind: "MONTHLY" }, "2027-01-01", { count: 6, end: "2027-03-01" })).toEqual([
      "2027-01-01",
      "2027-02-01",
      "2027-03-01",
    ]);
    expect(firstDates({ kind: "MONTHLY" }, "2027-01-01", { count: 6, occurrences: 2 })).toEqual([
      "2027-01-01",
      "2027-02-01",
    ]);
  });

  it("gives nothing for a recurrence the backend refuses", () => {
    expect(firstDates({ kind: "MONTHLY", interval: 100 }, "2027-01-01", { count: 6 })).toEqual([]);
    expect(firstDates({ kind: "FORTNIGHTLY" }, "2027-01-01", { count: 6 })).toEqual([]);
  });
});
