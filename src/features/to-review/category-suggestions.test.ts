import { describe, expect, it } from "vitest";

import { shownCategory, suggestionHint, type CategorySuggestion } from "./category-suggestions";
import type { ImportedTransaction } from "./to-review-query";

const uncategorised = "uncategorised";

function row(suggestions: CategorySuggestion[] | undefined): ImportedTransaction {
  return {
    imported_transaction_id: "row-1",
    statement_import_id: "import-1",
    account_id: "account-1",
    state: "PENDING",
    line: 2,
    booking_date: "2026-11-18",
    transaction_date: "2026-11-18",
    amount: { amount: "-4.20", currency: "EUR" },
    description: "Bol.com order 4471",
    ...(suggestions === undefined ? {} : { category_suggestions: suggestions }),
  };
}

const learned: CategorySuggestion = { category_id: "groceries", source: "LEARNED" };
const byRule: CategorySuggestion = { category_id: "salary", source: "RULE", rule_ids: ["r1"] };
const similar: CategorySuggestion = { category_id: "transport", source: "SIMILAR" };
const conflict: CategorySuggestion[] = [
  { category_id: "groceries", source: "RULE", rule_ids: ["r1", "r2"] },
  { category_id: "housing", source: "RULE", rule_ids: ["r3"] },
];
const threeSimilar: CategorySuggestion[] = ["eating", "food", "groceries"].map((category_id) => ({
  category_id,
  source: "SIMILAR",
}));

/** What the picker shows, and what's beside it, before the member picks. */
function shown(suggestions: CategorySuggestion[] | undefined, picked?: string) {
  const subject = row(suggestions);
  const category = shownCategory(subject, picked, uncategorised);
  return { category, hint: suggestionHint(subject, category, uncategorised) };
}

describe("a row's picker and its suggestions", () => {
  it("starts in Uncategorised with nothing beside it without suggestions", () => {
    expect(shown(undefined)).toEqual({ category: uncategorised, hint: undefined });
    expect(shown([])).toEqual({ category: uncategorised, hint: undefined });
  });

  it.each([
    ["Learned", learned],
    ["a single Rule", byRule],
    ["a single Similar", similar],
  ])("starts on %s's Category, with its badge", (_, suggestion) => {
    expect(shown([suggestion])).toEqual({
      category: suggestion.category_id,
      hint: { kind: "badge", suggestion },
    });
  });

  it("drops the badge once the member picks another Category", () => {
    expect(shown([learned], "food")).toEqual({ category: "food", hint: undefined });
    expect(shown([learned], "groceries").hint).toEqual({ kind: "badge", suggestion: learned });
  });

  it("pre-selects nothing for a Conflict, with chips and the note", () => {
    expect(shown(conflict)).toEqual({
      category: uncategorised,
      hint: { kind: "chips", suggestions: conflict, conflict: true },
    });
  });

  it("drops the Conflict note once a Category is picked, keeping the chips", () => {
    expect(shown(conflict, "housing")).toEqual({
      category: "housing",
      hint: { kind: "chips", suggestions: conflict, conflict: false },
    });
  });

  it("pre-selects nothing for three Similar, which aren't a Conflict", () => {
    expect(shown(threeSimilar)).toEqual({
      category: uncategorised,
      hint: { kind: "chips", suggestions: threeSimilar, conflict: false },
    });
  });

  it("keeps the member's pick over a pre-selection", () => {
    expect(shown([byRule], uncategorised).category).toBe(uncategorised);
  });
});
