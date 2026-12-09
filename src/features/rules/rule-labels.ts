// How the Rules screens name what the API gives them by ID: Categories,
// Rules (deleted ones too), Category sources, members, and the moments a
// Rule application was applied and undone (rules-and-suggestions spec).
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { useRules } from "../../components/rules";
import { flattenCategories } from "../../lib/categories";
import { useRealmId } from "../../lib/realm-id";

type CategorySource = components["schemas"]["CategorySource"];

/** A moment in the User's locale and zone: "Nov 5, 2026, 8:20 PM". */
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value),
  );

/** The outcomes the contract lists. It is an extensible enum: an unknown one is shown as sent. */
const outcomes = [
  "APPLIED",
  "RESTORED",
  "SKIPPED_CHANGED",
  "SKIPPED_REVERSED",
  "SKIPPED_CLOSED_MONTH",
] as const;
type Outcome = (typeof outcomes)[number];
const isKnownOutcome = (outcome: string): outcome is Outcome =>
  (outcomes as readonly string[]).includes(outcome);

/** Whether the outcome is one an undo skipped. */
export const isSkipped = (outcome: string) => outcome.startsWith("SKIPPED_");

/**
 * Names for the Household's Categories and Rules; the route's loaders have
 * read both.
 */
export function useRuleLabels(householdId: string) {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const { api } = useApi();
  const rules = useRules(householdId);
  const { data: tree } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  );
  const categoryPaths = useMemo(
    () => new Map(flattenCategories(tree.items).map(({ id, path }) => [id, path.join(" › ")])),
    [tree],
  );
  const ruleNames = useMemo(
    () => new Map(rules.map(({ rule_id, name }) => [rule_id, name])),
    [rules],
  );

  const categoryPath = (id: string) => categoryPaths.get(id) ?? t("deletedCategory");
  const ruleName = (id: string) => ruleNames.get(id) ?? t("deletedRule");
  return {
    categoryPath,
    ruleName,
    /** Whether the Rule is still the Household's. */
    isLive: (id: string) => ruleNames.has(id),
    ruleNames: (ids: readonly string[]) => ids.map(ruleName).join(", "),
    /** "Rule: Bol.com", "Learned", "By hand"; nothing when there is no source. */
    sourceLabel: (source: CategorySource | undefined) => {
      switch (source?.kind) {
        case "RULE":
          return t("source.rule", { names: (source.rule_ids ?? []).map(ruleName).join(", ") });
        case "LEARNED":
          return t("source.learned");
        case "MANUAL":
          return t("source.manual");
        default:
          return undefined;
      }
    },
    outcome: (outcome: string) =>
      isKnownOutcome(outcome) ? t(`applications.outcomes.${outcome}`) : outcome,
  };
}

/**
 * Members by name, from the Household's member list (the route's loader has
 * read it): one without a name is "a member", one no longer in it "a former
 * member".
 */
export function useMemberNames(householdId: string): (userId: string) => string {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const { api } = useApi();
  const { data: members } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/members",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  );
  return (userId) => {
    const member = members.items.find(({ user_id }) => user_id === userId);
    if (member === undefined) {
      return t("formerMember");
    }
    return member.display_name ?? t("unnamedMember");
  };
}
