// The Household's Rules, every page in one query: the Rules page lists them,
// and To review names a suggestion's Rules from them (rules-and-suggestions
// spec). A Household has few Rules, so one query holds them all.
import { queryOptions, useSuspenseQuery, type QueryClient } from "@tanstack/react-query";

import type { Api } from "../api/client";
import { useApi } from "../api/context";
import type { components } from "../api/schema.gen";
import { unwrap } from "../api/unwrap";

export type Rule = components["schemas"]["Rule"];
export type RuleConditions = components["schemas"]["RuleConditions"];

const path = "/households/{household_id}/rules";
const pageSize = 200;

/**
 * The key every read of the Household's Rules starts with
 * (openapi-react-query's), so invalidating it refreshes them all.
 */
export const rulesKey = (householdId: string) =>
  ["get", path, { params: { path: { household_id: householdId } } }] as const;

/**
 * After any Rule write (create, change, enable, disable, delete): the Rules,
 * and every To review listing of the Household, whose Category suggestions
 * the Rules decide (rules-and-suggestions spec, "Suggestions in To review").
 */
export const refreshAfterRuleWrite = (queryClient: QueryClient, householdId: string) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: rulesKey(householdId) }),
    queryClient.invalidateQueries({
      queryKey: [
        "get",
        "/households/{household_id}/accounts/{account_id}/imported-transactions",
        { params: { path: { household_id: householdId } } },
      ],
    }),
  ]);

/**
 * After a Rule was applied to past Transactions: every read of the
 * Household, as Transactions changed Category in any of its Accounts.
 */
export const refreshAfterRuleApplication = (queryClient: QueryClient, householdId: string) =>
  queryClient.invalidateQueries({
    predicate: ({ queryKey }) => {
      const [method, , options] = queryKey as [unknown, unknown, unknown];
      return (
        method === "get" &&
        typeof options === "object" &&
        options !== null &&
        (options as { params?: { path?: { household_id?: unknown } } }).params?.path
          ?.household_id === householdId
      );
    },
  });

/** Every one of the Household's Rules, by name, read page by page. */
export function rulesQuery(fetchClient: Api["fetchClient"], householdId: string) {
  return queryOptions({
    queryKey: [...rulesKey(householdId), "all-pages"],
    queryFn: async () => {
      const items: Rule[] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await fetchClient.GET(path, {
            params: {
              path: { household_id: householdId },
              query: { limit: pageSize, ...(cursor === undefined ? {} : { cursor }) },
            },
          }),
        );
        items.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor !== undefined);
      return items;
    },
  });
}

/** The Household's Rules, read by the route's loader first. */
export function useRules(householdId: string): Rule[] {
  const { fetchClient } = useApi();
  return useSuspenseQuery(rulesQuery(fetchClient, householdId)).data;
}

export type RuleApplication = components["schemas"]["RuleApplication"];

const applicationsPath = "/households/{household_id}/rule-applications";

/**
 * Every one of the Household's Rule applications, newest first, read page by
 * page (rules-and-suggestions spec, "Applications and Undo"): the
 * Applications tab lists and filters them, and an items page finds its own
 * among them, as the contract reads none by ID. Members apply Rules by hand,
 * so a Household has few. Its key starts as openapi-react-query's would, so
 * `refreshAfterRuleApplication` reads it again.
 */
export function ruleApplicationsQuery(fetchClient: Api["fetchClient"], householdId: string) {
  return queryOptions({
    queryKey: [
      "get",
      applicationsPath,
      { params: { path: { household_id: householdId } } },
      "all-pages",
    ] as const,
    queryFn: async () => {
      const items: RuleApplication[] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await fetchClient.GET(applicationsPath, {
            params: {
              path: { household_id: householdId },
              query: { limit: pageSize, ...(cursor === undefined ? {} : { cursor }) },
            },
          }),
        );
        items.push(...page.items);
        cursor = page.next_cursor;
      } while (cursor !== undefined);
      return items;
    },
  });
}

/** The Household's Rule applications, read by the route's loader first. */
export function useRuleApplications(householdId: string): RuleApplication[] {
  const { fetchClient } = useApi();
  return useSuspenseQuery(ruleApplicationsQuery(fetchClient, householdId)).data;
}
