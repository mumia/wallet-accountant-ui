// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Decimal } from "../api/schema.gen";
import { fixtureToday } from "../test/server";
import {
  exactUnits,
  inForce,
  mergedOnMove,
  mergePlans,
  overridden,
  overriddenInYear,
  periodIn,
  periodInYear,
  plannedFor,
  plannedForYear,
  switchesOutsideJanuary,
  unplannedOverrides,
  withChange,
  withOverride,
  withoutOverride,
  type Period,
  type Plan,
  type PlanChange,
} from "./budgets";
import { scenarios, seededHousehold, type MockState } from "./db";

const change = (from_month: string, period: Period, amount?: Decimal): PlanChange => ({
  from_month,
  period,
  ...(amount === undefined ? {} : { amount }),
});

/** The hand-off's Food: 1,000 a month from 2027-01, 1,100 from 2027-04, 1,500 in December. */
const food: Plan = {
  changes: [change("2027-01", "MONTHLY", "1000.00"), change("2027-04", "MONTHLY", "1100.00")],
  overrides: [{ month: "2027-12", amount: "1500.00" }],
};

describe("withChange", () => {
  it("replaces the plan from its month until the next later change, which stays", () => {
    const plan: Plan = {
      changes: [change("2027-01", "MONTHLY", "1000.00"), change("2027-07", "MONTHLY", "900.00")],
      overrides: [],
    };
    const raised = withChange(plan, change("2027-04", "MONTHLY", "1100.00"));
    expect(raised?.changes.map(({ from_month }) => from_month)).toEqual([
      "2027-01",
      "2027-04",
      "2027-07",
    ]);
    expect(raised && plannedFor(raised, "2027-06")).toBe("1100.00");
    expect(raised && plannedFor(raised, "2027-07")).toBe("900.00");
  });

  it("replaces a change from the same month", () => {
    const changed = withChange(food, change("2027-04", "MONTHLY", "1200.00"));
    expect(changed?.changes).toEqual([
      change("2027-01", "MONTHLY", "1000.00"),
      change("2027-04", "MONTHLY", "1200.00"),
    ]);
  });

  it("records nothing for the same change again", () => {
    expect(withChange(food, change("2027-04", "MONTHLY", "1100.00"))).toBeUndefined();
  });
});

describe("a plan at a month", () => {
  it("is the latest change on or before it, then the month's override", () => {
    expect(inForce(food, "2026-12")).toBeUndefined();
    expect(plannedFor(food, "2027-03")).toBe("1000.00");
    expect(plannedFor(food, "2027-11")).toBe("1100.00");
    expect(plannedFor(food, "2027-12")).toBe("1500.00");
    expect(overridden(food, "2027-12")).toBe(true);
    expect(overridden(food, "2027-11")).toBe(false);
  });

  it("has no plan for a yearly month, nor after an end", () => {
    const plan: Plan = {
      changes: [change("2027-01", "YEARLY", "1200.00"), change("2028-01", "YEARLY")],
      overrides: [],
    };
    expect(periodIn(plan, "2027-05")).toBe("YEARLY");
    expect(plannedFor(plan, "2027-05")).toBeUndefined();
    expect(periodIn(plan, "2028-05")).toBeUndefined();
  });

  it("adds up a monthly year's months, overrides included, and gives a yearly year's amount", () => {
    expect(plannedForYear(food, 2027, 2)).toBe("13300.00");
    expect(periodInYear(food, 2027)).toBe("MONTHLY");
    expect(overriddenInYear(food, 2027)).toBe(true);
    const yearly: Plan = { changes: [change("2027-01", "YEARLY", "1200.00")], overrides: [] };
    expect(plannedForYear(yearly, 2027, 2)).toBe("1200.00");
    expect(plannedForYear(yearly, 2026, 2)).toBeUndefined();
  });

  it("adds up only the months a monthly Budget covers", () => {
    const plan: Plan = {
      changes: [change("2027-10", "MONTHLY", "100.00"), change("2027-12", "MONTHLY")],
      overrides: [],
    };
    expect(plannedForYear(plan, 2027, 2)).toBe("200.00");
  });
});

describe("switchesOutsideJanuary", () => {
  const monthly = (from: string) => change(from, "MONTHLY", "10.00");

  it("refuses a yearly change outside a January", () => {
    expect(
      switchesOutsideJanuary({ changes: [change("2027-07", "YEARLY", "1.00")], overrides: [] }),
    ).toBe(true);
  });

  it("refuses a switch from yearly to monthly outside a January", () => {
    const plan = withChange(
      { changes: [change("2027-01", "YEARLY", "1.00")], overrides: [] },
      monthly("2027-07"),
    );
    expect(plan && switchesOutsideJanuary(plan)).toBe(true);
  });

  it("refuses ending a yearly Budget outside a January", () => {
    const plan = withChange(
      { changes: [change("2027-01", "YEARLY", "1.00")], overrides: [] },
      change("2027-07", "YEARLY"),
    );
    expect(plan && switchesOutsideJanuary(plan)).toBe(true);
  });

  it("refuses a January change that leaves a later change switching mid-year", () => {
    const plan = withChange(
      { changes: [monthly("2027-07")], overrides: [] },
      change("2027-01", "YEARLY", "1.00"),
    );
    expect(plan && switchesOutsideJanuary(plan)).toBe(true);
  });

  it("allows monthly changes in any month, a resume after an end, and yearly from a January", () => {
    expect(switchesOutsideJanuary(food)).toBe(false);
    expect(
      switchesOutsideJanuary({
        changes: [
          change("2027-01", "YEARLY", "1.00"),
          change("2028-01", "YEARLY"),
          monthly("2028-05"),
        ],
        overrides: [],
      }),
    ).toBe(false);
    expect(
      switchesOutsideJanuary({
        changes: [monthly("2027-03"), change("2028-01", "YEARLY", "1.00")],
        overrides: [],
      }),
    ).toBe(false);
  });
});

describe("overrides", () => {
  it("sets, replaces and clears a month's amount; the same again records nothing", () => {
    const set = withOverride(food, { month: "2027-06", amount: "0.00" });
    expect(set?.overrides.map(({ month }) => month)).toEqual(["2027-06", "2027-12"]);
    expect(set && plannedFor(set, "2027-06")).toBe("0.00");
    expect(withOverride(food, { month: "2027-12", amount: "1500.00" })).toBeUndefined();
    expect(withoutOverride(food, "2027-12")?.overrides).toEqual([]);
    expect(withoutOverride(food, "2027-06")).toBeUndefined();
  });

  it("survive a change to the Recurring amount", () => {
    const raised = withChange(food, change("2027-06", "MONTHLY", "1300.00"));
    expect(raised && plannedFor(raised, "2027-12")).toBe("1500.00");
    expect(raised && unplannedOverrides(raised)).toEqual([]);
  });

  it("a switch to yearly or an end leaves without a monthly Budget are dropped", () => {
    const withLater = {
      ...food,
      overrides: [...food.overrides, { month: "2028-12", amount: "1600.00" as const }],
    };
    const yearly = withChange(withLater, change("2028-01", "YEARLY", "15000.00"));
    expect(yearly && unplannedOverrides(yearly)).toEqual([{ month: "2028-12", amount: "1600.00" }]);
  });

  it("an end before a later monthly change drops only the months between", () => {
    const plan: Plan = {
      changes: [change("2027-01", "MONTHLY", "100.00"), change("2027-09", "MONTHLY", "120.00")],
      overrides: [
        { month: "2027-04", amount: "1.00" },
        { month: "2027-06", amount: "2.00" },
        { month: "2027-08", amount: "3.00" },
        { month: "2027-10", amount: "4.00" },
      ],
    };
    const ended = withChange(plan, change("2027-05", "MONTHLY"));
    expect(ended && unplannedOverrides(ended).map(({ month }) => month)).toEqual([
      "2027-06",
      "2027-08",
    ]);
  });
});

describe("exactUnits", () => {
  it("reads an amount within the places, trailing zeros allowed", () => {
    expect(exactUnits("12.5", 2)).toBe(1250n);
    expect(exactUnits("12.500", 2)).toBe(1250n);
    expect(exactUnits("12.505", 2)).toBeUndefined();
    expect(exactUnits("12.5", 0)).toBeUndefined();
  });
});

describe("mergePlans", () => {
  const monthly = (amount: Decimal, from = "2027-01"): Plan => ({
    changes: [change(from, "MONTHLY", amount)],
    overrides: [],
  });

  it("adds a monthly plan into a monthly root, month by month, overrides included", () => {
    expect(mergePlans(food, monthly("200.00"), 2, 2027)).toEqual({
      changes: [change("2027-01", "MONTHLY", "1200.00"), change("2027-04", "MONTHLY", "1300.00")],
      overrides: [{ month: "2027-12", amount: "1700.00" }],
    });
  });

  it("divides a yearly plan by 12 into a monthly root, the remainder in December", () => {
    const yearly: Plan = { changes: [change("2027-01", "YEARLY", "1000.00")], overrides: [] };
    expect(mergePlans(monthly("100.00"), yearly, 2, 2027)).toEqual({
      changes: [change("2027-01", "MONTHLY", "183.33")],
      overrides: [{ month: "2027-12", amount: "183.37" }],
    });
    // Up to the year of the move, when that is later.
    expect(mergePlans(monthly("100.00"), yearly, 2, 2028).overrides).toEqual([
      { month: "2027-12", amount: "183.37" },
      { month: "2028-12", amount: "183.37" },
    ]);
  });

  it("adds up a monthly plan's twelve months into a yearly root", () => {
    const yearly: Plan = { changes: [change("2027-01", "YEARLY", "1200.00")], overrides: [] };
    expect(mergePlans(yearly, food, 2, 2027)).toEqual({
      changes: [change("2027-01", "YEARLY", "14500.00"), change("2028-01", "YEARLY", "14400.00")],
      overrides: [],
    });
  });

  it("carries the plan over unchanged into a root with no Budget", () => {
    expect(mergePlans({ changes: [], overrides: [] }, food, 2, 2027)).toEqual(food);
  });

  it("leaves a year neither plans without a Budget", () => {
    const ends: Plan = {
      changes: [change("2027-01", "MONTHLY", "100.00"), change("2027-03", "MONTHLY")],
      overrides: [],
    };
    expect(mergePlans(ends, monthly("50.00", "2029-01"), 2, 2027)).toEqual({
      changes: [
        change("2027-01", "MONTHLY", "100.00"),
        change("2027-03", "MONTHLY"),
        change("2029-01", "MONTHLY", "50.00"),
      ],
      overrides: [],
    });
  });
});

describe("mergedOnMove", () => {
  const home = seededHousehold.household_id;
  const state = scenarios.household(fixtureToday);
  const id = (name: string) =>
    (state.categories[home] ?? []).find((category) => category.name === name)?.category_id ?? "";
  const plan = (merged: MockState, name: string) => merged.budgets?.[home]?.[id(name)];

  it("merges into the root of the new parent and leaves the moved Category with no Budget", () => {
    // Food: 1,000 a month, 1,100 from April, 1,500 in December 2026; Car insurance 1,200 a year.
    const merged = mergedOnMove(state, home, id("Car insurance"), id("Groceries"), 2026);
    expect(plan(merged, "Food")).toEqual({
      changes: [change("2026-01", "MONTHLY", "1100.00"), change("2026-04", "MONTHLY", "1200.00")],
      overrides: [{ month: "2026-12", amount: "1600.00" }],
    });
    expect(plan(merged, "Car insurance")).toEqual({ changes: [], overrides: [] });
  });

  it("moves the Budget to a root that has none", () => {
    const merged = mergedOnMove(state, home, id("Car insurance"), id("Housing"), 2026);
    expect(plan(merged, "Housing")).toEqual(plan(state, "Car insurance"));
  });

  it("merges nothing for an unbudgeted Category, or under its own sub-tree", () => {
    expect(mergedOnMove(state, home, id("Transport"), id("Food"), 2026)).toBe(state);
    expect(mergedOnMove(state, home, id("Food"), id("Groceries"), 2026)).toBe(state);
  });
});
