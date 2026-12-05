// The Household's Scheduled transactions, every page in one query (spec, "The
// Scheduled transactions tab"): a Household has few, so the list reads them
// all, by name.
import { queryOptions, type QueryClient } from "@tanstack/react-query";

import type { Api } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";

export type ScheduledTransaction = components["schemas"]["ScheduledTransaction"];
export type ScheduledTerm = components["schemas"]["ScheduledTerm"];

const path = "/households/{household_id}/scheduled-transactions";
const pageSize = 200;

/**
 * The key every read of the Household's Scheduled transactions starts with
 * (openapi-react-query's), so invalidating it refreshes the list and each one's page.
 */
export const scheduledKey = (householdId: string) =>
  ["get", path, { params: { path: { household_id: householdId } } }] as const;

/** After a Scheduled transaction write: every list of them. */
export const refreshAfterScheduledWrite = (queryClient: QueryClient, householdId: string) =>
  queryClient.invalidateQueries({ queryKey: scheduledKey(householdId) });

/**
 * Every one of the Household's Scheduled transactions, by name, read page by
 * page; with `accountId`, those on that Account or with it as their
 * Counterpart Account.
 */
export function scheduledTransactionsQuery(
  fetchClient: Api["fetchClient"],
  householdId: string,
  accountId?: string,
) {
  return queryOptions({
    queryKey: [...scheduledKey(householdId), "all-pages", accountId ?? null],
    queryFn: async () => {
      const items: ScheduledTransaction[] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await fetchClient.GET(path, {
            params: {
              path: { household_id: householdId },
              query: {
                limit: pageSize,
                ...(accountId === undefined ? {} : { account_id: accountId }),
                ...(cursor === undefined ? {} : { cursor }),
              },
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
