// The Household's Budgets: every page of `listBudgets` in one query, and what
// to read again after a Budget write (budgets spec, "The Budgets page and the
// Plans tab"). A Household has a Budget per root Category at most, so one
// query holds them all.
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";

import type { Api } from "../api/client";
import { useApi } from "../api/context";
import type { components } from "../api/schema.gen";
import { unwrap } from "../api/unwrap";
import { useRealmId } from "./realm-id";

type Budget = components["schemas"]["Budget"];

const path = "/realms/{realm_id}/households/{household_id}/budgets";
const pageSize = 200;

/** Every one of the Household's Budgets, by Category name, read page by page. */
export function budgetsQuery(
  fetchClient: Api["fetchClient"],
  realmId: string,
  householdId: string,
) {
  return queryOptions({
    // Starts as openapi-react-query's key, so a write invalidates it by that prefix.
    queryKey: [
      "get",
      path,
      { params: { path: { realm_id: realmId, household_id: householdId } } },
      "all-pages",
    ],
    queryFn: async () => {
      const items: Budget[] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await fetchClient.GET(path, {
            params: {
              path: { realm_id: realmId, household_id: householdId },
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

/** The Household's Budgets, read by the route's loader first. */
export function useBudgets(householdId: string): Budget[] {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  return useSuspenseQuery(budgetsQuery(fetchClient, realmId, householdId)).data;
}

/** One Category's Budget; an empty plan when it has none. Not read while `enabled` is false. */
export function useBudget(householdId: string, categoryId: string, enabled = true) {
  const realmId = useRealmId();
  const { api } = useApi();
  return api.useQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/budgets/{category_id}",
    { params: { path: { realm_id: realmId, household_id: householdId, category_id: categoryId } } },
    { enabled },
  );
}

/**
 * After any Budget write: the plans (the list and each Budget) and both views,
 * whose planned and remaining amounts follow the plans.
 */
export function useRefreshBudgets(householdId: string) {
  const realmId = useRealmId();
  const queryClient = useQueryClient();
  const params = { params: { path: { realm_id: realmId, household_id: householdId } } };
  return () =>
    Promise.all(
      [
        path,
        "/realms/{realm_id}/households/{household_id}/budgets/{category_id}",
        "/realms/{realm_id}/households/{household_id}/budget-months/{month}",
        "/realms/{realm_id}/households/{household_id}/budget-years/{year}",
      ].map((key) => queryClient.invalidateQueries({ queryKey: ["get", key, params] })),
    );
}
