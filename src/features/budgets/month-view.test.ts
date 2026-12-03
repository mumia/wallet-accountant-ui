import { describe, expect, it } from "vitest";

import type { Decimal } from "../../lib/money";
import {
  isEmpty,
  notes,
  progress,
  remainingWords,
  splitRoots,
  type BudgetRoot,
  type BudgetSide,
} from "./month-view";

const eur = (amount: Decimal) => ({ amount, currency: "EUR" });
const usd = (amount: Decimal) => ({ amount, currency: "USD" });

const root = (fields: Partial<BudgetRoot>): BudgetRoot => ({
  category_id: "0190f5f2-7c00-7000-8000-00000000c001",
  name: "Food",
  period: "MONTHLY",
  planned: eur("1100.00"),
  overridden: false,
  actual: eur("920.40"),
  remaining: eur("179.60"),
  children: [],
  ...fields,
});

describe("remainingWords", () => {
  it.each([
    ["EXPENSE", "179.60", "left", "179.60", "plain"],
    ["EXPENSE", "0.00", "left", "0.00", "plain"],
    ["EXPENSE", "-8.00", "over", "8.00", "warning"],
    ["INCOME", "3000.00", "toCome", "3000.00", "plain"],
    ["INCOME", "-200.00", "abovePlan", "200.00", "positive"],
    ["INCOME", "0.00", "asPlanned", "0.00", "plain"],
  ] as const)("%s remaining %s reads %s %s", (side, remaining, word, amount, tone) => {
    expect(remainingWords(side, eur(remaining))).toEqual({ word, amount: eur(amount), tone });
  });
});

describe("progress", () => {
  it("is actual ÷ planned on a monthly root", () => {
    expect(progress(root({ actual: eur("550.00"), remaining: eur("550.00") }))).toEqual({
      share: 0.5,
      over: false,
    });
  });

  it("is full and over when the actual passes the plan", () => {
    expect(progress(root({ actual: eur("1108.00"), remaining: eur("-8.00") }))).toEqual({
      share: 1,
      over: true,
    });
  });

  it("is full and over with spending against a 0 plan", () => {
    expect(
      progress(root({ planned: eur("0.00"), actual: eur("5.00"), remaining: eur("-5.00") })),
    ).toEqual({ share: 1, over: true });
  });

  it("is none for a yearly root or one without a Budget", () => {
    const unplanned: BudgetRoot = {
      category_id: "0190f5f2-7c00-7000-8000-00000000c002",
      name: "Car insurance",
      period: "YEARLY",
      overridden: false,
      actual: eur("0.00"),
      children: [],
    };
    expect(progress({ ...unplanned, period: "YEARLY" })).toBeUndefined();
    expect(progress({ ...unplanned, period: null })).toBeUndefined();
  });
});

describe("splitRoots", () => {
  it("keeps the API's order and adds up what's outside any Budget", () => {
    const side: BudgetSide = {
      planned_total: eur("1100.00"),
      actual_total: eur("1050.65"),
      categories: [
        root({ name: "Car insurance", period: "YEARLY", actual: eur("0.00") }),
        root({ name: "Food" }),
        root({ name: "Housing", period: null, actual: eur("100.10") }),
        root({ name: "Transport", period: null, actual: eur("30.15") }),
      ],
    };
    const split = splitRoots(side);
    expect(split.budgeted.map(({ name }) => name)).toEqual(["Car insurance", "Food"]);
    expect(split.notBudgeted.map(({ name }) => name)).toEqual(["Housing", "Transport"]);
    expect(split.outsideAnyBudget).toEqual(eur("130.25"));
  });

  it("is 0.00 outside any Budget when every root has one", () => {
    const side: BudgetSide = {
      planned_total: eur("1100.00"),
      actual_total: eur("920.40"),
      categories: [root({})],
    };
    expect(splitRoots(side).outsideAnyBudget).toEqual(eur("0.00"));
  });
});

describe("notes", () => {
  const none = { money_in: eur("0.00"), money_out: eur("0.00") };

  it("is none when everything is categorised and in the Base currency", () => {
    expect(notes({ uncategorised: none, not_converted: [] })).toEqual([]);
  });

  it("names Uncategorised money out, in, or both", () => {
    expect(
      notes({ uncategorised: { ...none, money_out: eur("62.15") }, not_converted: [] }),
    ).toEqual([{ kind: "uncategorised", flow: { moneyOut: eur("62.15") } }]);
    expect(
      notes({
        uncategorised: { money_in: eur("120.00"), money_out: eur("350.40") },
        not_converted: [],
      }),
    ).toEqual([
      { kind: "uncategorised", flow: { moneyIn: eur("120.00"), moneyOut: eur("350.40") } },
    ]);
  });

  it("adds one note per currency left out", () => {
    expect(
      notes({
        uncategorised: none,
        not_converted: [
          {
            currency: "GBP",
            money_in: { amount: "5.00", currency: "GBP" },
            money_out: usd("0.00"),
          },
          { currency: "USD", money_in: usd("0.00"), money_out: usd("19.99") },
        ],
      }),
    ).toEqual([
      {
        kind: "notConverted",
        currency: "GBP",
        flow: { moneyIn: { amount: "5.00", currency: "GBP" } },
      },
      { kind: "notConverted", currency: "USD", flow: { moneyOut: usd("19.99") } },
    ]);
  });
});

describe("isEmpty", () => {
  const side = (categories: BudgetRoot[]): BudgetSide => ({
    planned_total: eur("0.00"),
    actual_total: eur("0.00"),
    categories,
  });

  it("is empty without roots on either side", () => {
    expect(isEmpty({ income: side([]), expense: side([]) })).toBe(true);
    expect(isEmpty({ income: side([]), expense: side([root({})]) })).toBe(false);
  });
});
