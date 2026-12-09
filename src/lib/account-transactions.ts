// An Account's Transactions by Booking month, read by the Account area and by
// the screens that look Transactions up (a Scheduled transaction's Matches).
import { queryOptions } from "@tanstack/react-query";

import type { Api } from "../api/client";
import type { components } from "../api/schema.gen";
import { unwrap } from "../api/unwrap";
import type { Month } from "./month";

export type AccountTransaction = components["schemas"]["AccountTransaction"];
type Page = components["schemas"]["AccountTransactionPage"];

const path = "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/transactions";
const pageSize = 200;

/**
 * Every Transactions read of the Account starts with this key, in the shape
 * openapi-react-query uses, so a write elsewhere can invalidate it by path.
 */
export function transactionsKey(realmId: string, householdId: string, accountId: string) {
  return [
    "get",
    path,
    { params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } } },
  ];
}

function monthKey(
  realmId: string,
  householdId: string,
  accountId: string,
  month: Month,
  inTransit: boolean,
) {
  const pathParams = { realm_id: realmId, household_id: householdId, account_id: accountId };
  const query = inTransit ? { booking_month: month, in_transit: true } : { booking_month: month };
  return ["get", path, { params: { path: pathParams, query } }, "all-pages"];
}

/** A page of the Account's Transactions. */
export async function readPage(
  fetchClient: Api["fetchClient"],
  realmId: string,
  householdId: string,
  accountId: string,
  query: { booking_month?: Month; in_transit?: true; cursor?: string },
): Promise<Page> {
  return unwrap(
    await fetchClient.GET(path, {
      params: {
        path: { realm_id: realmId, household_id: householdId, account_id: accountId },
        query: { ...query, limit: pageSize },
      },
    }),
  );
}

/**
 * One month, every page of it; with `inTransit`, only its Transfer legs In
 * transit, as the backend filters them (`in_transit=true`). For reading
 * several months at once (`useQueries`).
 */
export function monthTransactionsQuery(
  fetchClient: Api["fetchClient"],
  realmId: string,
  householdId: string,
  accountId: string,
  month: Month,
  inTransit = false,
) {
  return queryOptions({
    queryKey: [...monthKey(realmId, householdId, accountId, month, inTransit)],
    queryFn: async () => {
      const items: AccountTransaction[] = [];
      let cursor: string | undefined;
      do {
        const next: Page = unwrap(
          await fetchClient.GET(path, {
            params: {
              path: { realm_id: realmId, household_id: householdId, account_id: accountId },
              query: {
                booking_month: month,
                limit: pageSize,
                ...(inTransit ? { in_transit: true } : {}),
                ...(cursor === undefined ? {} : { cursor }),
              },
            },
          }),
        );
        items.push(...next.items);
        cursor = next.next_cursor;
      } while (cursor !== undefined);
      return items;
    },
  });
}

/**
 * Every Transfer leg In transit on the Account, from every month, every page
 * (`in_transit=true` without `booking_month`): where the Match dialog finds
 * the other leg (standalone-match spec, "The Match… dialog"). Read afresh
 * each time it is shown.
 */
export function inTransitLegsQuery(
  fetchClient: Api["fetchClient"],
  realmId: string,
  householdId: string,
  accountId: string,
) {
  const pathParams = { realm_id: realmId, household_id: householdId, account_id: accountId };
  return queryOptions({
    queryKey: [
      "get",
      path,
      { params: { path: pathParams, query: { in_transit: true } } },
      "all-pages",
    ],
    queryFn: async () => {
      const items: AccountTransaction[] = [];
      let cursor: string | undefined;
      do {
        const next: Page = unwrap(
          await fetchClient.GET(path, {
            params: {
              path: pathParams,
              query: {
                in_transit: true,
                limit: pageSize,
                ...(cursor === undefined ? {} : { cursor }),
              },
            },
          }),
        );
        items.push(...next.items);
        cursor = next.next_cursor;
      } while (cursor !== undefined);
      return items;
    },
    staleTime: 0,
  });
}
