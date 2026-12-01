import { describe, expect, it } from "vitest";

import { ruleFormValues } from "./rule-form-model";
import { prefilledRuleValues } from "./rule-prefill";

const kinds: Record<string, string> = { housing: "EXPENSE", salary: "INCOME" };
const kindOf = (id: string) => kinds[id];

describe("prefilledRuleValues", () => {
  it("is the Other party, the direction, the Category and the Party as name", () => {
    expect(
      prefilledRuleValues({ party: "Ikea", direction: "OUT", category_id: "housing" }, kindOf),
    ).toEqual({
      ...ruleFormValues(),
      name: "Ikea",
      conditions: {
        party: { operator: "EQUALS", value: "Ikea" },
        description: { operator: "", value: "" },
      },
      direction: "OUT",
      categoryId: "housing",
      applyToPast: false,
    });
  });

  it("is the description without a Party", () => {
    const values = prefilledRuleValues(
      { description: "TRF SALARY NOV", direction: "IN", category_id: "salary" },
      kindOf,
    );
    expect(values.name).toBe("TRF SALARY NOV");
    expect(values.conditions).toEqual({
      party: { operator: "", value: "" },
      description: { operator: "EQUALS", value: "TRF SALARY NOV" },
    });
    expect(values.direction).toBe("IN");
    expect(values.categoryId).toBe("salary");
  });

  it("cuts the name to 100 characters", () => {
    const long = "é".repeat(150);
    const values = prefilledRuleValues({ description: long, direction: "OUT" }, kindOf);
    expect(values.name).toBe("é".repeat(100));
    expect(values.conditions.description.value).toBe(long);
  });

  it.each([
    ["doesn't fit the direction", "salary"],
    ["isn't one", "unknown"],
  ])("drops a Category that %s", (_, categoryId) => {
    expect(
      prefilledRuleValues({ party: "Ikea", direction: "OUT", category_id: categoryId }, kindOf)
        .categoryId,
    ).toBeNull();
  });

  it("is a new Rule's form without a Party or description", () => {
    expect(prefilledRuleValues({}, kindOf)).toEqual(ruleFormValues());
  });
});
