import { describe, expect, it } from "vitest";

import { isHandPicked, ruleFromRow } from "./make-a-rule";
import type { ImportedTransaction } from "./to-review-query";

function row(change: Partial<ImportedTransaction> = {}): ImportedTransaction {
  return {
    imported_transaction_id: "row-1",
    statement_import_id: "import-1",
    account_id: "account-1",
    state: "PENDING",
    line: 2,
    booking_date: "2026-11-02",
    transaction_date: "2026-11-02",
    amount: { amount: "-89.00", currency: "EUR" },
    description: "IKEA AMSTERDAM 1234",
    party: "Ikea",
    ...change,
  };
}

const categories = [
  { id: "uncategorised", kind: "INTERNAL", name: "Uncategorised" },
  { id: "housing", kind: "EXPENSE", name: "Housing" },
  { id: "salary", kind: "INCOME", name: "Salary" },
];
const kindOf = (id: string) => categories.find((category) => category.id === id)?.kind;

describe("ruleFromRow", () => {
  it("takes the Party, money out, and the Category", () => {
    expect(ruleFromRow(row(), "housing", kindOf)).toEqual({
      party: "Ikea",
      direction: "OUT",
      category_id: "housing",
    });
  });

  it("takes the description without a Party, and money in for a positive amount", () => {
    const withoutParty = row({ amount: { amount: "2400.00", currency: "EUR" } });
    delete withoutParty.party;
    expect(ruleFromRow(withoutParty, "salary", kindOf)).toEqual({
      description: "IKEA AMSTERDAM 1234",
      direction: "IN",
      category_id: "salary",
    });
  });

  it("counts a zero amount as money out", () => {
    expect(
      ruleFromRow(row({ amount: { amount: "0.00", currency: "EUR" } }), undefined, kindOf),
    ).toMatchObject({ direction: "OUT" });
  });

  it.each([
    ["Uncategorised", "uncategorised"],
    ["a Transfer", "transfer:account-2"],
    ["a Category of the other direction", "salary"],
    ["no Category", undefined],
  ])("leaves the Category out for %s", (_, categoryId) => {
    expect(ruleFromRow(row(), categoryId, kindOf)).not.toHaveProperty("category_id");
  });
});

describe("isHandPicked", () => {
  it("is a Category on a row without suggestions", () => {
    expect(isHandPicked(row(), "housing", categories)).toBe(true);
  });

  it("is a Category that isn't among the row's suggestions", () => {
    const suggested = row({
      category_suggestions: [{ category_id: "groceries", source: "LEARNED" }],
    });
    expect(isHandPicked(suggested, "housing", categories)).toBe(true);
    expect(isHandPicked(suggested, "groceries", categories)).toBe(false);
  });

  it("isn't any of several suggestions", () => {
    const suggested = row({
      category_suggestions: [
        { category_id: "groceries", source: "SIMILAR" },
        { category_id: "housing", source: "SIMILAR" },
      ],
    });
    expect(isHandPicked(suggested, "housing", categories)).toBe(false);
  });

  it.each([
    ["Uncategorised", "uncategorised"],
    ["a Transfer", "transfer:account-2"],
    ["no Category", undefined],
  ])("isn't %s", (_, categoryId) => {
    expect(isHandPicked(row(), categoryId, categories)).toBe(false);
  });
});
