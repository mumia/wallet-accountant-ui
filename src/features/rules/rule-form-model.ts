// The Rule form's model (rules-and-suggestions spec, "The Rules page: list
// and form"): its values, the checks it makes before sending, what it sends,
// how the direction filters the Category, and where a refusal shows.
import type { TFunction } from "i18next";
import { z } from "zod";

import { isProblem } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import type { Rule, RuleConditions } from "../../components/rules";

type RuleCreation = components["schemas"]["RuleCreation"];
type RuleChange = components["schemas"]["RuleChange"];
type RuleProblem = components["schemas"]["RuleProblem"];
type RuleConflictProblem = components["schemas"]["RuleConflictProblem"];
type RulePreviewRequest = components["schemas"]["RulePreviewRequest"];

/** A text condition's operators, in the order offered. */
export const operators = ["EQUALS", "CONTAINS", "STARTS_WITH"] as const;

/** A text condition in the form: no operator means no condition. */
export interface TextField {
  operator: string;
  value: string;
}

export type Direction = "" | "IN" | "OUT";

export interface RuleFormValues {
  name: string;
  conditions: { party: TextField; description: TextField };
  /** The Account it's limited to; empty for any. */
  accountId: string;
  direction: Direction;
  categoryId: string | null;
  enabled: boolean;
  /** A new Rule's "Also recategorise past Transactions". */
  applyToPast: boolean;
}

/** A field a message can show on. */
export type RuleField =
  | "name"
  | "conditions"
  | "conditions.party.value"
  | "conditions.description.value"
  | "accountId"
  | "direction"
  | "categoryId";

const textFields = ["party", "description"] as const;

/** The form's values for `rule`, or a new Rule's: Other party contains, enabled. */
export function ruleFormValues(rule?: Rule): RuleFormValues {
  if (rule === undefined) {
    return {
      name: "",
      conditions: {
        party: { operator: "CONTAINS", value: "" },
        description: { operator: "", value: "" },
      },
      accountId: "",
      direction: "",
      categoryId: null,
      enabled: true,
      applyToPast: false,
    };
  }
  const text = (condition: RuleConditions["party"]): TextField => ({
    operator: condition?.operator ?? "",
    value: condition?.value ?? "",
  });
  const { direction } = rule.conditions;
  return {
    name: rule.name,
    conditions: {
      party: text(rule.conditions.party),
      description: text(rule.conditions.description),
    },
    accountId: rule.conditions.account_id ?? "",
    direction: direction === "IN" || direction === "OUT" ? direction : "",
    categoryId: rule.category_id,
    enabled: rule.enabled,
    applyToPast: false,
  };
}

/** The checks made before sending, mirroring the backend's. */
export function ruleFormSchema(t: TFunction<"rules">) {
  const text = z.object({ operator: z.string(), value: z.string() });
  return z
    .object({
      name: z.string().trim().min(1, t("form.nameRequired")).max(100, t("form.nameTooLong")),
      conditions: z.object({ party: text, description: text }),
      accountId: z.string(),
      direction: z.enum(["", "IN", "OUT"]),
      categoryId: z.string().nullable(),
      enabled: z.boolean(),
      applyToPast: z.boolean(),
    })
    .superRefine((values, context) => {
      const given = textFields.filter((key) => values.conditions[key].operator !== "");
      if (given.length === 0) {
        context.addIssue({
          code: "custom",
          path: ["conditions"],
          message: t("form.noTextCondition"),
        });
      }
      for (const key of given) {
        const { value } = values.conditions[key];
        if (value.trim() === "") {
          context.addIssue({
            code: "custom",
            path: ["conditions", key, "value"],
            message: t("form.valueRequired"),
          });
        } else if (value.trim().length > 200) {
          context.addIssue({
            code: "custom",
            path: ["conditions", key, "value"],
            message: t("form.valueTooLong"),
          });
        }
      }
      if (values.categoryId === null) {
        context.addIssue({
          code: "custom",
          path: ["categoryId"],
          message: t("form.categoryRequired"),
        });
      }
    });
}

/** The conditions the form's values make, text trimmed. */
export function ruleConditions(values: RuleFormValues): RuleConditions {
  const conditions: RuleConditions = {};
  for (const key of textFields) {
    const { operator, value } = values.conditions[key];
    if (operator !== "") {
      conditions[key] = { operator, value: value.trim() };
    }
  }
  if (values.accountId !== "") {
    conditions.account_id = values.accountId;
  }
  if (values.direction !== "") {
    conditions.direction = values.direction;
  }
  return conditions;
}

/**
 * What Create sends. `appliedCount`, the count its preview gave, applies the
 * Rule to past Transactions; a count of 0 applies nothing, so sends no apply.
 */
export function ruleCreation(
  values: RuleFormValues,
  categoryId: string,
  appliedCount?: number,
): RuleCreation {
  return {
    name: values.name.trim(),
    enabled: values.enabled,
    conditions: ruleConditions(values),
    category_id: categoryId,
    ...(appliedCount === undefined || appliedCount === 0
      ? {}
      : { apply_retroactively: true, expected_count: appliedCount }),
  };
}

const sameText = (a: RuleConditions["party"], b: RuleConditions["party"]) =>
  a?.operator === b?.operator && a?.value === b?.value;

/** Whether two sets of conditions are the same, as the backend compares them. */
export function sameConditions(a: RuleConditions, b: RuleConditions): boolean {
  return (
    sameText(a.party, b.party) &&
    sameText(a.description, b.description) &&
    a.account_id === b.account_id &&
    a.direction === b.direction
  );
}

/**
 * Whether saving `values` changes `rule`'s conditions or Category, which
 * always applies it to past Transactions, so the form previews first.
 * Sending them unchanged doesn't count.
 */
export function changesDefinition(rule: Rule, values: RuleFormValues): boolean {
  return (
    values.categoryId !== rule.category_id ||
    !sameConditions(ruleConditions(values), rule.conditions)
  );
}

/**
 * Whether saving `values` enables `rule` and, as asked when it was enabled
 * from the list (`applyOnEnable`), applies it to past Transactions.
 */
export function enablesWithApply(rule: Rule, values: RuleFormValues, applyOnEnable: boolean) {
  return applyOnEnable && values.enabled && !rule.enabled;
}

/**
 * What Save sends for `rule`: what changed (the name, Enabled, the
 * conditions, the Category); undefined when nothing did. `appliedCount`, the
 * count the preview gave, goes with a change to the conditions or Category
 * (0 included), and with an enable that applies (`applyOnEnable`) unless it
 * is 0.
 */
export function ruleChange(
  rule: Rule,
  values: RuleFormValues,
  options: { applyOnEnable?: boolean; appliedCount?: number | undefined } = {},
): RuleChange | undefined {
  const change: RuleChange = {};
  const name = values.name.trim();
  if (name !== rule.name) {
    change.name = name;
  }
  if (values.enabled !== rule.enabled) {
    change.enabled = values.enabled;
  }
  const conditions = ruleConditions(values);
  if (!sameConditions(conditions, rule.conditions)) {
    change.conditions = conditions;
  }
  if (values.categoryId !== null && values.categoryId !== rule.category_id) {
    change.category_id = values.categoryId;
  }
  const { applyOnEnable = false, appliedCount } = options;
  if (appliedCount !== undefined) {
    const enabling = enablesWithApply(rule, values, applyOnEnable) && appliedCount > 0;
    if (enabling) {
      change.apply_retroactively = true;
    }
    if (enabling || changesDefinition(rule, values)) {
      change.expected_count = appliedCount;
    }
  }
  return Object.keys(change).length === 0 ? undefined : change;
}

/** What the preview of `values` sends: the definition as it will be, and the Rule's ID when it exists. */
export function previewRequest(
  values: RuleFormValues,
  categoryId: string,
  ruleId?: string,
): RulePreviewRequest {
  return {
    ...(ruleId === undefined ? {} : { rule_id: ruleId }),
    conditions: ruleConditions(values),
    category_id: categoryId,
  };
}

/** A refused apply whose preview is out of date: nothing was saved. */
export function isPreviewStale(
  error: unknown,
): error is RuleConflictProblem & { expected_count: number; count: number } {
  return (
    isProblem(error) &&
    error.type === "/problems/rule-preview-stale" &&
    typeof (error as RuleConflictProblem).count === "number" &&
    typeof (error as RuleConflictProblem).expected_count === "number"
  );
}

/** The Category kinds a direction takes: Income for money in, Expense for money out. */
export function kindsFor(direction: Direction): readonly ("EXPENSE" | "INCOME")[] {
  if (direction === "IN") {
    return ["INCOME"];
  }
  if (direction === "OUT") {
    return ["EXPENSE"];
  }
  return ["EXPENSE", "INCOME"];
}

/** Whether a Category of `kind` fits `direction`. */
export function fitsDirection(kind: string, direction: Direction): boolean {
  return (kindsFor(direction) as readonly string[]).includes(kind);
}

const isRuleProblem = (error: unknown): error is RuleProblem => isProblem(error);

/**
 * Where a refused write shows, as the backend's hand-off maps it: the fields
 * and the problem's text. Undefined for a refusal that belongs to the form as
 * a whole.
 */
export function problemFields(
  error: unknown,
  values: RuleFormValues,
): { fields: RuleField[]; message: string } | undefined {
  if (!isRuleProblem(error)) {
    return undefined;
  }
  const message = error.detail ?? error.title;
  const on = (...fields: RuleField[]) => ({ fields, message });
  switch (error.type) {
    case "/problems/rule-name-taken":
      return on("name");
    case "/problems/internal-category":
    case "/problems/invalid-category":
      return on("categoryId");
    case "/problems/invalid-rule":
      break;
    default:
      return undefined;
  }
  switch (error.reason) {
    case "INVALID_NAME":
      return on("name");
    case "NO_TEXT_CONDITION":
      return on("conditions");
    case "EMPTY_VALUE": {
      // The backend checks the Other party first.
      const blank = textFields.find(
        (key) =>
          values.conditions[key].operator !== "" && values.conditions[key].value.trim() === "",
      );
      return on(
        blank === "description" ? "conditions.description.value" : "conditions.party.value",
      );
    }
    case "DIRECTION_CATEGORY_KIND":
      return on("direction", "categoryId");
    case "UNKNOWN_ACCOUNT":
      return on("accountId");
    default:
      return undefined;
  }
}
