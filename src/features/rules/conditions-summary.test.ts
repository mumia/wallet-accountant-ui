import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import { initI18n } from "../../app/i18n";
import { conditionsSummary } from "./conditions-summary";

beforeAll(async () => {
  await initI18n();
});

const accounts: Record<string, string> = { bank: "Bank" };
const summary = (conditions: Parameters<typeof conditionsSummary>[0]) =>
  conditionsSummary(conditions, (id) => accounts[id], i18next.getFixedT("en", "rules"));

describe("conditionsSummary", () => {
  it("reads every condition, in order: Other party, description, direction, Account", () => {
    expect(
      summary({
        party: { operator: "CONTAINS", value: "mercadona" },
        description: { operator: "STARTS_WITH", value: "trf" },
        direction: "OUT",
        account_id: "bank",
      }),
    ).toEqual([
      { text: "Other party contains", value: "mercadona" },
      { text: "Description starts with", value: "trf" },
      { text: "money out" },
      { text: "Bank" },
    ]);
  });

  it("reads EQUALS as is, and money in", () => {
    expect(summary({ party: { operator: "EQUALS", value: "Bol.com" }, direction: "IN" })).toEqual([
      { text: "Other party is", value: "Bol.com" },
      { text: "money in" },
    ]);
  });

  it("reads an Account it doesn't know as deleted, and unknown values as sent", () => {
    expect(
      summary({
        description: { operator: "MATCHES", value: "x" },
        direction: "SIDEWAYS",
        account_id: "gone",
      }),
    ).toEqual([
      { text: "Description MATCHES", value: "x" },
      { text: "SIDEWAYS" },
      { text: "a deleted Account" },
    ]);
  });
});
