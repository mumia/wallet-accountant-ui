import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../../app/i18n";
import type { Rule } from "../../components/rules";
import {
  fitsDirection,
  kindsFor,
  problemFields,
  ruleChange,
  ruleCreation,
  ruleFormSchema,
  ruleFormValues,
  type RuleFormValues,
} from "./rule-form-model";

beforeAll(async () => {
  await initI18n();
});

const t = () => i18next.getFixedT("en", "rules");

const valid = (change: Partial<RuleFormValues> = {}): RuleFormValues => ({
  ...ruleFormValues(),
  name: "Supermarket",
  conditions: {
    party: { operator: "CONTAINS", value: "mercadona" },
    description: { operator: "", value: "" },
  },
  categoryId: "groceries",
  ...change,
});

/** Each field's message, by path, or none when the values pass. */
function issues(values: RuleFormValues): Record<string, string> {
  const result = ruleFormSchema(t()).safeParse(values);
  return Object.fromEntries(
    (result.error?.issues ?? []).map(({ path, message }) => [path.join("."), message]),
  );
}

const rule: Rule = {
  rule_id: "rule",
  name: "Supermarket",
  enabled: true,
  conditions: { party: { operator: "CONTAINS", value: "mercadona" }, direction: "OUT" },
  category_id: "groceries",
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

describe("ruleFormSchema", () => {
  it("passes a Rule with a name, a text condition and a Category", () => {
    expect(issues(valid())).toEqual({});
  });

  it("needs a name that isn't blank, of at most 100 characters", () => {
    expect(issues(valid({ name: "   " }))).toEqual({ name: "Give the Rule a name" });
    expect(issues(valid({ name: "a".repeat(101) }))).toEqual({
      name: "A name has at most 100 characters",
    });
    expect(issues(valid({ name: ` ${"a".repeat(100)} ` }))).toEqual({});
  });

  it("needs an Other party or description condition", () => {
    const none = { operator: "", value: "" };
    expect(issues(valid({ conditions: { party: none, description: none } }))).toEqual({
      conditions: "Add an Other party or description condition",
    });
    expect(
      issues(
        valid({
          conditions: { party: none, description: { operator: "STARTS_WITH", value: "trf" } },
        }),
      ),
    ).toEqual({});
  });

  it("needs a value for each condition given, of at most 200 characters", () => {
    expect(
      issues(
        valid({
          conditions: {
            party: { operator: "EQUALS", value: "  " },
            description: { operator: "CONTAINS", value: "x".repeat(201) },
          },
        }),
      ),
    ).toEqual({
      "conditions.party.value": "Enter the text to compare with",
      "conditions.description.value": "The text has at most 200 characters",
    });
  });

  it("needs a Category", () => {
    expect(issues(valid({ categoryId: null }))).toEqual({ categoryId: "Pick a Category" });
  });
});

describe("what the form sends", () => {
  it("creates with the conditions given, trimmed, and no apply", () => {
    expect(
      ruleCreation(
        valid({
          name: " Supermarket ",
          conditions: {
            party: { operator: "CONTAINS", value: " mercadona " },
            description: { operator: "", value: "left over" },
          },
          accountId: "bank",
          direction: "OUT",
          enabled: false,
        }),
        "groceries",
      ),
    ).toEqual({
      name: "Supermarket",
      enabled: false,
      conditions: {
        party: { operator: "CONTAINS", value: "mercadona" },
        account_id: "bank",
        direction: "OUT",
      },
      category_id: "groceries",
    });
  });

  it("starts a new Rule on Other party contains, enabled, in either direction", () => {
    expect(ruleFormValues()).toMatchObject({
      conditions: { party: { operator: "CONTAINS" }, description: { operator: "" } },
      direction: "",
      categoryId: null,
      enabled: true,
    });
  });

  it("saves only a new name or Enabled, and nothing when neither changed", () => {
    const values = ruleFormValues(rule);
    expect(ruleChange(rule, values)).toBeUndefined();
    expect(ruleChange(rule, { ...values, name: " Supermarket " })).toBeUndefined();
    expect(ruleChange(rule, { ...values, name: "Shops", enabled: false })).toEqual({
      name: "Shops",
      enabled: false,
    });
  });
});

describe("direction and Category", () => {
  it("offers Income for money in, Expense for money out, both for either", () => {
    expect(kindsFor("IN")).toEqual(["INCOME"]);
    expect(kindsFor("OUT")).toEqual(["EXPENSE"]);
    expect(kindsFor("")).toEqual(["EXPENSE", "INCOME"]);
  });

  it("says which Categories fit a direction", () => {
    expect(fitsDirection("EXPENSE", "OUT")).toBe(true);
    expect(fitsDirection("EXPENSE", "IN")).toBe(false);
    expect(fitsDirection("INCOME", "OUT")).toBe(false);
    expect(fitsDirection("INCOME", "")).toBe(true);
  });
});

describe("problemFields", () => {
  const problem = (type: string, reason?: string) => ({
    type,
    title: "Refused",
    status: type === "/problems/rule-name-taken" ? 409 : 422,
    detail: "Why",
    ...(reason === undefined ? {} : { reason }),
  });
  const fieldsOf = (error: unknown, values = valid()) => problemFields(error, values)?.fields;

  it("shows a taken or invalid name on Name, with the problem's text", () => {
    expect(problemFields(problem("/problems/rule-name-taken"), valid())).toEqual({
      fields: ["name"],
      message: "Why",
    });
    expect(fieldsOf(problem("/problems/invalid-rule", "INVALID_NAME"))).toEqual(["name"]);
  });

  it("shows each invalid-rule reason on its field", () => {
    const invalid = (reason: string) => problem("/problems/invalid-rule", reason);
    expect(fieldsOf(invalid("NO_TEXT_CONDITION"))).toEqual(["conditions"]);
    expect(fieldsOf(invalid("DIRECTION_CATEGORY_KIND"))).toEqual(["direction", "categoryId"]);
    expect(fieldsOf(invalid("UNKNOWN_ACCOUNT"))).toEqual(["accountId"]);
    expect(fieldsOf(invalid("UNKNOWN_OPERATOR"))).toBeUndefined();
    expect(fieldsOf(invalid("UNKNOWN_DIRECTION"))).toBeUndefined();
    expect(fieldsOf(invalid("SOMETHING_NEW"))).toBeUndefined();
  });

  it("shows a blank value on the condition that has it, the Other party first", () => {
    const empty = problem("/problems/invalid-rule", "EMPTY_VALUE");
    expect(fieldsOf(empty)).toEqual(["conditions.party.value"]);
    expect(
      fieldsOf(
        empty,
        valid({
          conditions: {
            party: { operator: "CONTAINS", value: "x" },
            description: { operator: "EQUALS", value: " " },
          },
        }),
      ),
    ).toEqual(["conditions.description.value"]);
  });

  it("shows an Internal or unknown Category on Category", () => {
    expect(fieldsOf(problem("/problems/internal-category"))).toEqual(["categoryId"]);
    expect(fieldsOf(problem("/problems/invalid-category"))).toEqual(["categoryId"]);
  });

  it("leaves any other failure to the form", () => {
    expect(fieldsOf(problem("about:blank"))).toBeUndefined();
    expect(fieldsOf(new TypeError("Failed to fetch"))).toBeUndefined();
  });
});
