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

/** What Create sends: no apply to past Transactions (that's ticket 05). */
export function ruleCreation(values: RuleFormValues, categoryId: string): RuleCreation {
  return {
    name: values.name.trim(),
    enabled: values.enabled,
    conditions: ruleConditions(values),
    category_id: categoryId,
  };
}

/** What Save sends for `rule`: only a new name or Enabled; undefined when neither changed. */
export function ruleChange(rule: Rule, values: RuleFormValues): RuleChange | undefined {
  const change: RuleChange = {};
  const name = values.name.trim();
  if (name !== rule.name) {
    change.name = name;
  }
  if (values.enabled !== rule.enabled) {
    change.enabled = values.enabled;
  }
  return Object.keys(change).length === 0 ? undefined : change;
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
