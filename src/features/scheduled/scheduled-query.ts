// The Household's Scheduled transactions, every page in one query (spec, "The
// Scheduled transactions tab"): a Household has few, so the list reads them
// all, by name.
import { queryOptions, type QueryClient } from "@tanstack/react-query";

import type { Api } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";

export type ScheduledTransaction = components["schemas"]["ScheduledTransaction"];
export type ScheduledTerm = components["schemas"]["ScheduledTerm"];
export type Occurrence = components["schemas"]["Occurrence"];

const path = "/households/{household_id}/scheduled-transactions";
const pageSize = 200;

/**
 * The key every read of the Household's Scheduled transactions starts with
 * (openapi-react-query's), so invalidating it refreshes the list and each one's page.
 */
export const scheduledKey = (householdId: string) =>
  ["get", path, { params: { path: { household_id: householdId } } }] as const;

/** The paths whose reads a Scheduled transaction or Occurrence write changes. */
const plannedPaths = new Set([
  path,
  `${path}/{scheduled_transaction_id}`,
  `${path}/{scheduled_transaction_id}/occurrences`,
  "/households/{household_id}/occurrences",
  "/households/{household_id}/forecast",
]);

/** The Household a read's key (openapi-react-query's) is for, if any. */
function householdOfKey(key: readonly unknown[]): string | undefined {
  const init = key[2] as { params?: { path?: { household_id?: unknown } } } | undefined;
  const id = init?.params?.path?.household_id;
  return typeof id === "string" ? id : undefined;
}

/**
 * After a Scheduled transaction or Occurrence write: the lists of them, each
 * one's page and Occurrences, the Household's Occurrences and its Forecast.
 */
export const refreshAfterScheduledWrite = (queryClient: QueryClient, householdId: string) =>
  queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === "get" &&
      typeof queryKey[1] === "string" &&
      plannedPaths.has(queryKey[1]) &&
      householdOfKey(queryKey) === householdId,
  });

/** One Scheduled transaction's read (`getScheduledTransaction`). */
export const scheduledTransactionQuery = (
  api: Api["api"],
  householdId: string,
  scheduledTransactionId: string,
) =>
  api.queryOptions("get", `${path}/{scheduled_transaction_id}`, {
    params: {
      path: { household_id: householdId, scheduled_transaction_id: scheduledTransactionId },
    },
  });

/** Its Occurrences dated `from` to `until`, both included, in every state. */
export const scheduledOccurrencesQuery = (
  api: Api["api"],
  householdId: string,
  scheduledTransactionId: string,
  range: { from: string; until: string },
) =>
  api.queryOptions("get", `${path}/{scheduled_transaction_id}/occurrences`, {
    params: {
      path: { household_id: householdId, scheduled_transaction_id: scheduledTransactionId },
      query: range,
    },
  });

/**
 * The Household's Occurrences to work through (`listOccurrences`): every
 * Overdue and Due one, and the Upcoming ones up to `until` (today + 30 days
 * when absent). Without `until` it is the read the nav's Overdue count shares.
 */
export const householdOccurrencesQuery = (
  api: Api["api"],
  householdId: string,
  until: string | undefined,
) =>
  api.queryOptions("get", "/households/{household_id}/occurrences", {
    params: {
      path: { household_id: householdId },
      ...(until === undefined ? {} : { query: { until } }),
    },
  });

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
