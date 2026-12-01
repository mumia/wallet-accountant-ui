// The Household's Rules, every page in one query: the Rules page lists them,
// and To review names a suggestion's Rules from them (rules-and-suggestions
// spec). A Household has few Rules, so one query holds them all.
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";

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
