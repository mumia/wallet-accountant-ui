import { describe, expect, it } from "vitest";

import type { Decimal } from "../../lib/money";
import {
  droppedBy,
  fromMonth,
  januariesOnly,
  nowAndNext,
  problemField,
  timeline,
  type Budget,
} from "./plan";

const eur = (amount: string) => ({ amount: amount as Decimal, currency: "EUR" });

// The hand-off's Food: 1,000 a month from January 2027, 1,100 from April, 1,500
// for December 2027 and 1,600 for December 2028.
const food: Budget = {
  category_id: "food",
  changes: [
    { from_month: "2027-01", period: "MONTHLY", amount: eur("1000.00") },
    { from_month: "2027-04", period: "MONTHLY", amount: eur("1100.00") },
  ],
  overrides: [
    { month: "2027-12", amount: eur("1500.00") },
    { month: "2028-12", amount: eur("1600.00") },
  ],
};

const carInsurance: Budget = {
  category_id: "car-insurance",
  changes: [{ from_month: "2027-01", period: "YEARLY", amount: eur("1200.00") }],
  overrides: [],
};

describe("nowAndNext", () => {
  it("gives the Recurring amount in force, not the month's override", () => {
    expect(nowAndNext(food, "2027-12")).toEqual({
      now: { kind: "amount", period: "MONTHLY", amount: "1100.00" },
    });
  });

  it("gives the next later change", () => {
    expect(nowAndNext(food, "2027-02")).toEqual({
      now: { kind: "amount", period: "MONTHLY", amount: "1000.00" },
      next: { kind: "amount", period: "MONTHLY", amount: "1100.00", from: "2027-04" },
    });
  });

  it("says a Budget hasn't started yet, and when it does", () => {
    expect(nowAndNext(carInsurance, "2026-12")).toEqual({
      now: { kind: "notStarted" },
      next: { kind: "amount", period: "YEARLY", amount: "1200.00", from: "2027-01" },
    });
  });

  it("says when a Budget ended, and when it ends", () => {
    const ended: Budget = {
      ...food,
      changes: [...food.changes, { from_month: "2027-05", period: "MONTHLY" }],
    };
    expect(nowAndNext(ended, "2027-06")).toEqual({ now: { kind: "ended", from: "2027-05" } });
    expect(nowAndNext(ended, "2027-04").next).toEqual({ kind: "end", from: "2027-05" });
  });
});

describe("timeline", () => {
  it("lists changes and overrides by month, each override with its Recurring amount", () => {
    expect(timeline(food)).toEqual([
      { kind: "change", month: "2027-01", period: "MONTHLY", amount: "1000.00" },
      { kind: "change", month: "2027-04", period: "MONTHLY", amount: "1100.00" },
      { kind: "override", month: "2027-12", amount: "1500.00", recurring: "1100.00" },
      { kind: "override", month: "2028-12", amount: "1600.00", recurring: "1100.00" },
    ]);
  });

  it("puts a change before an override in the same month, and an end without an amount", () => {
    const budget: Budget = {
      category_id: "x",
      changes: [
        { from_month: "2027-03", period: "MONTHLY", amount: eur("10.00") },
        { from_month: "2027-06", period: "MONTHLY" },
      ],
      overrides: [{ month: "2027-03", amount: eur("5.00") }],
    };
    expect(timeline(budget)).toEqual([
      { kind: "change", month: "2027-03", period: "MONTHLY", amount: "10.00" },
      { kind: "override", month: "2027-03", amount: "5.00", recurring: "10.00" },
      { kind: "change", month: "2027-06", period: "MONTHLY" },
    ]);
  });
});

describe("the From field", () => {
  const empty: Budget = { category_id: "x", changes: [], overrides: [] };

  it("offers any month for a monthly draft of a monthly or new Budget", () => {
    expect(januariesOnly(food, "MONTHLY", "2027-07")).toBe(false);
    expect(januariesOnly(empty, "MONTHLY", "2027-07")).toBe(false);
    expect(fromMonth(food, "MONTHLY", "2027-07")).toBe("2027-07");
  });

  it("offers Januaries only for Yearly, snapping to that year's January", () => {
    expect(januariesOnly(food, "YEARLY", "2027-07")).toBe(true);
    expect(fromMonth(empty, "YEARLY", "2028-07")).toBe("2028-01");
  });

  it("offers Januaries only where the Budget is yearly, even for a monthly draft", () => {
    expect(januariesOnly(carInsurance, "MONTHLY", "2027-07")).toBe(true);
    expect(fromMonth(carInsurance, "MONTHLY", "2027-07")).toBe("2027-01");
    // Before it starts, the month is free.
    expect(januariesOnly(carInsurance, "MONTHLY", "2026-07")).toBe(false);
  });
});

describe("droppedBy", () => {
  it("drops every later override on a switch to yearly", () => {
    expect(droppedBy(food, { from: "2028-01", period: "YEARLY", amount: "15000.00" })).toEqual([
      { month: "2028-12", amount: eur("1600.00") },
    ]);
  });

  it("drops every override from the month on an end", () => {
    expect(droppedBy(food, { from: "2027-05", period: "MONTHLY" })).toEqual(food.overrides);
  });

  it("keeps the overrides after a later change, which stays", () => {
    const resumed: Budget = {
      ...food,
      changes: [...food.changes, { from_month: "2028-09", period: "MONTHLY", amount: eur("900") }],
    };
    expect(droppedBy(resumed, { from: "2027-05", period: "MONTHLY" })).toEqual([
      { month: "2027-12", amount: eur("1500.00") },
    ]);
  });

  it("drops nothing for a monthly change", () => {
    expect(droppedBy(food, { from: "2027-05", period: "MONTHLY", amount: "1200.00" })).toEqual([]);
  });
});

describe("problemField", () => {
  const refused = (reason: string) => ({
    type: "/problems/invalid-budget",
    title: "Invalid Budget",
    status: 422,
    reason,
  });

  it.each([
    ["NOT_FROM_JANUARY", "from"],
    ["NEGATIVE_AMOUNT", "amount"],
    ["INVALID_AMOUNT", "amount"],
    ["NOT_MONTHLY", "month"],
    ["NOT_A_ROOT_CATEGORY", "form"],
    ["SOMETHING_NEW", "form"],
  ])("puts %s on %s", (reason, field) => {
    expect(problemField(refused(reason))).toBe(field);
  });

  it("puts the Category problems and anything else on the form", () => {
    for (const type of ["/problems/internal-category", "/problems/invalid-category"]) {
      expect(problemField({ type, title: "No", status: 422 })).toBe("form");
    }
    expect(problemField(new TypeError("offline"))).toBe("form");
  });
});
