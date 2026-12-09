// The Household's Scheduled transactions, every page in one query (spec, "The
// Scheduled transactions tab"): a Household has few, so the list reads them
// all, by name.
import { queryOptions } from "@tanstack/react-query";

import type { Api } from "../../api/client";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";

export type ScheduledTransaction = components["schemas"]["ScheduledTransaction"];
export type ScheduledTerm = components["schemas"]["ScheduledTerm"];
export type Occurrence = components["schemas"]["Occurrence"];

const path = "/realms/{realm_id}/households/{household_id}/scheduled-transactions";
const pageSize = 200;

/**
 * The key every read of the Household's Scheduled transactions starts with
 * (openapi-react-query's), so invalidating it refreshes the list and each one's page.
 */
export const scheduledKey = (realmId: string, householdId: string) =>
  ["get", path, { params: { path: { realm_id: realmId, household_id: householdId } } }] as const;

export { refreshAfterScheduledWrite } from "../../lib/scheduled-reads";

/** One Scheduled transaction's read (`getScheduledTransaction`). */
export const scheduledTransactionQuery = (
  api: Api["api"],
  realmId: string,
  householdId: string,
  scheduledTransactionId: string,
) =>
  api.queryOptions("get", `${path}/{scheduled_transaction_id}`, {
    params: {
      path: {
        realm_id: realmId,
        household_id: householdId,
        scheduled_transaction_id: scheduledTransactionId,
      },
    },
  });

/** Its Occurrences dated `from` to `until`, both included, in every state. */
export const scheduledOccurrencesQuery = (
  api: Api["api"],
  realmId: string,
  householdId: string,
  scheduledTransactionId: string,
  range: { from: string; until: string },
) =>
  api.queryOptions("get", `${path}/{scheduled_transaction_id}/occurrences`, {
    params: {
      path: {
        realm_id: realmId,
        household_id: householdId,
        scheduled_transaction_id: scheduledTransactionId,
      },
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
  realmId: string,
  householdId: string,
  until: string | undefined,
) =>
  api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/occurrences", {
    params: {
      path: { realm_id: realmId, household_id: householdId },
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
  realmId: string,
  householdId: string,
  accountId?: string,
) {
  return queryOptions({
    queryKey: [...scheduledKey(realmId, householdId), "all-pages", accountId ?? null],
    queryFn: async () => {
      const items: ScheduledTransaction[] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await fetchClient.GET(path, {
            params: {
              path: { realm_id: realmId, household_id: householdId },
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
