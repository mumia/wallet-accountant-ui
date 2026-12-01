// "Make a Rule" from a row in To review (rules-and-suggestions spec, "Make a
// Rule from a row"): what `rules/new` opens with, and when the Accept toast
// offers it.
import { counterpartOf } from "../../components/category-picker";
import { isUncategorised, signOf } from "../../lib/categories";
import type { NewRuleSearch } from "../../lib/search";
import type { ImportedTransaction } from "./to-review-query";

/**
 * What `rules/new` opens with for `row`: Other party is its Party (or
 * Description is its description, without one), money in for a positive
 * amount and money out otherwise, and `categoryId` when it is a Category whose
 * kind fits that direction (`kindOf` says each Category's): Income for money
 * in, Expense for money out, so never Uncategorised or a Transfer.
 */
export function ruleFromRow(
  row: ImportedTransaction,
  categoryId: string | undefined,
  kindOf: (categoryId: string) => string | undefined,
): NewRuleSearch {
  const direction = signOf(row.amount.amount) === "in" ? "IN" : "OUT";
  const fits =
    categoryId !== undefined && kindOf(categoryId) === (direction === "IN" ? "INCOME" : "EXPENSE");
  return {
    ...(row.party === undefined ? { description: row.description } : { party: row.party }),
    direction,
    ...(fits ? { category_id: categoryId } : {}),
  };
}

/**
 * Whether Accepting `row` with `categoryId` records a Manual source, so the
 * toast offers Make a Rule: a Category the member chose, not one of the row's
 * suggestions, not Uncategorised and not a Transfer. Decided from the
 * suggestions the row came with; the source isn't read back.
 */
export function isHandPicked(
  row: ImportedTransaction,
  categoryId: string | undefined,
  categories: readonly { id: string; kind: string; name: string }[],
): categoryId is string {
  if (categoryId === undefined || counterpartOf(categoryId) !== undefined) {
    return false;
  }
  const category = categories.find(({ id }) => id === categoryId);
  if (category === undefined || isUncategorised(category)) {
    return false;
  }
  return !(row.category_suggestions ?? []).some(
    (suggestion) => suggestion.category_id === categoryId,
  );
}
