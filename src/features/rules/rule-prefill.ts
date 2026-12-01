// A new Rule's form pre-filled from a row in To review (rules-and-suggestions
// spec, "Make a Rule from a row").
import type { NewRuleSearch } from "../../lib/search";
import { fitsDirection, ruleFormValues, type RuleFormValues } from "./rule-form-model";

/** A Rule's longest name, in characters (code points), as the backend counts. */
const nameLength = 100;

/**
 * The new Rule form's values for `prefill`: an **is** condition on the Other
 * party or description, the direction, the Category when its kind fits the
 * direction (`kindOf` says each Category's), and a name from the condition's
 * value, cut to 100 characters. "Also recategorise past Transactions" stays
 * unticked.
 */
export function prefilledRuleValues(
  prefill: NewRuleSearch,
  kindOf: (categoryId: string) => string | undefined,
): RuleFormValues {
  const values = ruleFormValues();
  const { party, description, direction = "", category_id: categoryId } = prefill;
  const text = party ?? description;
  if (text === undefined) {
    return { ...values, direction };
  }
  const is = { operator: "EQUALS", value: text };
  const none = { operator: "", value: "" };
  const kind = categoryId === undefined ? undefined : kindOf(categoryId);
  return {
    ...values,
    name: Array.from(text.trim()).slice(0, nameLength).join("").trim(),
    conditions:
      party === undefined ? { party: none, description: is } : { party: is, description: none },
    direction,
    categoryId:
      categoryId !== undefined && kind !== undefined && fitsDirection(kind, direction)
        ? categoryId
        : null,
  };
}
