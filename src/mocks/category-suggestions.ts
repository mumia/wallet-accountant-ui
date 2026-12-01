// The mock API's Category suggestions and Category sources, by the backend's
// steps (../wallet-accountant/internal/ingestion/domain/suggest.go and
// categorysource.go, and the trigram lookups in
// internal/ingestion/adapters/postgres/statementimports.go): Rules, else
// Learned, else Similar. Only the mock works them out: the UI never does.
import type { components } from "../api/schema.gen";
import type { ImportedRow, MockState } from "./db";
import { normalise } from "./rule-handlers";

type Category = components["schemas"]["Category"];
type CategorySuggestion = components["schemas"]["CategorySuggestion"];
type CategorySource = components["schemas"]["CategorySource"];
type Rule = components["schemas"]["Rule"];
type TextCondition = components["schemas"]["TextCondition"];

/** The least trigram similarity for a Similar suggestion (domain.SimilarityThreshold). */
export const similarityThreshold = 0.4;
/** How many Similar suggestions at most (domain.MaxSimilarSuggestions). */
const maxSimilar = 3;

type Direction = "IN" | "OUT";

/** A zero amount counts as money out (domain.DirectionOf). */
export const directionOf = (amount: string): Direction =>
  /^\s*-/.test(amount) || !/[1-9]/.test(amount) ? "OUT" : "IN";

/** Whether a Category of `kind` may be suggested for `amount` (domain.Fits): zero takes either. */
export function fits(kind: Category["kind"], amount: string): boolean {
  const zero = !/[1-9]/.test(amount);
  if (zero) {
    return true;
  }
  const out = /^\s*-/.test(amount);
  return kind === "EXPENSE" ? out : kind === "INCOME" ? !out : true;
}

/** A description as learned suggestions compare it: normalised, digits removed (domain.DescriptionKey). */
export const descriptionKey = (description: string) => normalise(description.replace(/\d/gu, " "));

/** What learned and similar suggestions compare (domain.LearnedKeyOf): the Party, else the description. */
interface LearnedKey {
  byDescription: boolean;
  key: string;
  direction: Direction;
}

function learnedKeyOf(row: Pick<ImportedRow, "party" | "description" | "amount">): LearnedKey {
  const party = normalise(row.party ?? "");
  const direction = directionOf(row.amount.amount);
  return party === ""
    ? { byDescription: true, key: descriptionKey(row.description), direction }
    : { byDescription: false, key: party, direction };
}

/** pg_trgm's trigrams: each run of letters and digits, lower case, padded "  word ". */
function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const padded = `  ${word} `;
    for (let index = 0; index + 3 <= padded.length; index += 1) {
      out.add(padded.slice(index, index + 3));
    }
  }
  return out;
}

/** pg_trgm's similarity(): shared trigrams over all of both. */
export function similarity(a: string, b: string): number {
  const left = trigrams(a);
  const right = trigrams(b);
  const shared = [...left].filter((trigram) => right.has(trigram)).length;
  const all = left.size + right.size - shared;
  return all === 0 ? 0 : shared / all;
}

/** A text condition holds on normalised text; an empty text (no Party) never does. */
function holds(condition: TextCondition | undefined, text: string | undefined): boolean {
  if (condition === undefined) {
    return true;
  }
  const normalised = normalise(text ?? "");
  const value = normalise(condition.value);
  if (normalised === "") {
    return false;
  }
  switch (condition.operator) {
    case "EQUALS":
      return normalised === value;
    case "CONTAINS":
      return normalised.includes(value);
    case "STARTS_WITH":
      return normalised.startsWith(value);
    default:
      return false;
  }
}

/** Whether every one of `conditions` holds on the row on `accountId` (domain RuleConditions.Matches). */
export function matches(
  conditions: Rule["conditions"],
  row: Pick<ImportedRow, "party" | "description" | "amount">,
  accountId: string,
): boolean {
  const { party, description, account_id, direction } = conditions;
  return (
    holds(party, row.party) &&
    holds(description, row.description) &&
    (account_id === undefined || account_id === accountId) &&
    (direction === undefined || direction === directionOf(row.amount.amount))
  );
}

/**
 * Step 1 (domain.RuleSuggestions): every enabled Rule that matches and whose
 * Category fits the row's direction; Rules agreeing on a Category give one
 * suggestion naming them all. By Category name, then ID.
 */
function ruleSuggestions(
  rules: readonly Rule[],
  categories: readonly Category[],
  row: ImportedRow,
  accountId: string,
): CategorySuggestion[] {
  const out: CategorySuggestion[] = [];
  for (const rule of rules) {
    const category = categories.find(({ category_id }) => category_id === rule.category_id);
    if (
      !rule.enabled ||
      category === undefined ||
      !matches(rule.conditions, row, accountId) ||
      !fits(category.kind, row.amount.amount)
    ) {
      continue;
    }
    const agreeing = out.find(({ category_id }) => category_id === rule.category_id);
    if (agreeing === undefined) {
      out.push({ category_id: rule.category_id, source: "RULE", rule_ids: [rule.rule_id] });
    } else {
      agreeing.rule_ids = [...(agreeing.rule_ids ?? []), rule.rule_id];
    }
  }
  const nameOf = (id: string) =>
    normalise(categories.find(({ category_id }) => category_id === id)?.name ?? "");
  for (const suggestion of out) {
    suggestion.rule_ids?.sort();
  }
  return out.sort(
    (a, b) =>
      nameOf(a.category_id).localeCompare(nameOf(b.category_id)) ||
      a.category_id.localeCompare(b.category_id),
  );
}

/**
 * The Household's Accepted rows with a Category: not Uncategorised and not a
 * Transfer leg (the backend's NULL category_id), with the Category their
 * Transaction has now.
 */
export function learnedFrom(
  state: MockState,
  householdId: string,
): { row: ImportedRow; categoryId: string }[] {
  const categories = state.categories[householdId] ?? [];
  return (state.accounts[householdId] ?? []).flatMap(({ account_id }) =>
    (state.importedRows?.[account_id] ?? []).flatMap((row) => {
      if (row.state !== "ACCEPTED") {
        return [];
      }
      const transaction = (state.transactions[account_id] ?? []).find(
        ({ transaction_id }) => transaction_id === row.transaction_id,
      );
      const category = categories.find(
        ({ category_id }) => category_id === transaction?.category_id,
      );
      return category === undefined || category.kind === "INTERNAL"
        ? []
        : [{ row, categoryId: category.category_id }];
    }),
  );
}

function keyOf(row: ImportedRow, byDescription: boolean): string {
  return byDescription ? descriptionKey(row.description) : normalise(row.party ?? "");
}

/**
 * Steps 2 and 3: the latest Accepted row with the same key and direction
 * (latest Booking date, then highest ID), else up to three Categories of
 * Accepted rows whose key is similar, each by its most similar row, most
 * similar first, then by ID.
 */
function learnedSuggestions(
  history: readonly { row: ImportedRow; categoryId: string }[],
  row: ImportedRow,
): CategorySuggestion[] {
  const { byDescription, key, direction } = learnedKeyOf(row);
  if (key === "") {
    return [];
  }
  const candidates = history.filter(
    (accepted) =>
      directionOf(accepted.row.amount.amount) === direction &&
      keyOf(accepted.row, byDescription) !== "",
  );
  const [learned] = candidates
    .filter((accepted) => keyOf(accepted.row, byDescription) === key)
    .sort(
      (a, b) =>
        b.row.booking_date.localeCompare(a.row.booking_date) ||
        b.row.imported_transaction_id.localeCompare(a.row.imported_transaction_id),
    );
  if (learned !== undefined) {
    return [{ category_id: learned.categoryId, source: "LEARNED" }];
  }
  const best = new Map<string, number>();
  for (const accepted of candidates) {
    const score = similarity(keyOf(accepted.row, byDescription), key);
    if (score >= similarityThreshold && score > (best.get(accepted.categoryId) ?? -1)) {
      best.set(accepted.categoryId, score);
    }
  }
  return [...best]
    .sort(([a, scoreA], [b, scoreB]) => scoreB - scoreA || a.localeCompare(b))
    .slice(0, maxSimilar)
    .map(([category_id]) => ({ category_id, source: "SIMILAR" }));
}

/** A pending row's Category suggestions (domain.Suggest): never undefined, empty when none. */
export function suggestionsFor(
  state: MockState,
  householdId: string,
  accountId: string,
  row: ImportedRow,
): CategorySuggestion[] {
  const fromRules = ruleSuggestions(
    state.rules?.[householdId] ?? [],
    state.categories[householdId] ?? [],
    row,
    accountId,
  );
  return fromRules.length > 0
    ? fromRules
    : learnedSuggestions(learnedFrom(state, householdId), row);
}

/**
 * The Category source an Accept records (domain.SourceOf): the suggestion it
 * picked, Manual for any other Category, none for Uncategorised.
 */
export function sourceOf(
  categoryId: string | undefined,
  suggestions: readonly CategorySuggestion[],
): CategorySource | undefined {
  if (categoryId === undefined) {
    return undefined;
  }
  const picked = suggestions.find(({ category_id }) => category_id === categoryId);
  if (picked === undefined) {
    return { kind: "MANUAL" };
  }
  return picked.source === "RULE"
    ? { kind: "RULE", rule_ids: picked.rule_ids ?? [] }
    : { kind: "LEARNED" };
}
