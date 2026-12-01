// What To review shows of a pending row's Category suggestions
// (rules-and-suggestions spec, "Suggestions in To review"). The backend works
// the suggestions out; this only decides how they show.
import type { components } from "../../api/schema.gen";
import type { ImportedTransaction } from "./to-review-query";

export type CategorySuggestion = components["schemas"]["CategorySuggestion"];

/**
 * The Category a row's picker shows, which its Accept sends: the member's
 * pick, else its one suggestion's Category, else Uncategorised. Two or more
 * suggestions pre-select nothing.
 */
export function shownCategory(
  row: ImportedTransaction,
  picked: string | undefined,
  uncategorised: string | undefined,
): string | undefined {
  if (picked !== undefined) {
    return picked;
  }
  const suggestions = row.category_suggestions ?? [];
  const [only] = suggestions;
  return suggestions.length === 1 && only !== undefined ? only.category_id : uncategorised;
}

/** Two or more Rules suggesting different Categories. */
export const isConflict = (suggestions: readonly CategorySuggestion[]) =>
  suggestions.filter(({ source }) => source === "RULE").length >= 2;

/**
 * What shows beside a row's picker: a badge saying why, while the picker
 * shows the one suggestion's Category; or a chip per suggestion when there
 * are several, with the Conflict note while the row is in Uncategorised.
 */
export type SuggestionHint =
  | { kind: "badge"; suggestion: CategorySuggestion }
  | { kind: "chips"; suggestions: readonly CategorySuggestion[]; conflict: boolean };

export function suggestionHint(
  row: ImportedTransaction,
  shown: string | undefined,
  uncategorised: string | undefined,
): SuggestionHint | undefined {
  const suggestions = row.category_suggestions ?? [];
  const [only] = suggestions;
  if (suggestions.length === 1 && only !== undefined) {
    return only.category_id === shown ? { kind: "badge", suggestion: only } : undefined;
  }
  if (suggestions.length > 1) {
    return {
      kind: "chips",
      suggestions,
      conflict: isConflict(suggestions) && shown === uncategorised,
    };
  }
  return undefined;
}
