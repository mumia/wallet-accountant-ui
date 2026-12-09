// An Account's months (spec, "Months, Month close, Reverse and Void"): the one
// list both screens read, and Month close and Reopen.
import { useMutation } from "@tanstack/react-query";

import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";
import { useRefetchAccountReads } from "../../lib/account-query";
import type { IsoDate } from "../../lib/date";
import type { Decimal } from "../../lib/money";
import { useRealmId } from "../../lib/realm-id";

export type AccountMonth = components["schemas"]["AccountMonth"];

const listPath = "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/months";
const monthPath =
  "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/months/{booking_month}";

function accountInit(realmId: string, householdId: string, accountId: string) {
  return {
    params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
  };
}

/** Every month of the Account, newest first; the route's loader fetches it. */
export function useMonths(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { api } = useApi();
  return api.useSuspenseQuery("get", listPath, accountInit(realmId, householdId, accountId));
}

export function useCloseMonth(householdId: string, accountId: string, currency: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const refetch = useRefetchAccountReads(householdId, accountId);
  return useMutation({
    mutationFn: async ({
      month,
      statementBalance,
      countedOn,
    }: {
      month: string;
      statementBalance: Decimal;
      /** A cash month's Cash count day; never sent for a statement Account. */
      countedOn?: IsoDate;
    }) =>
      unwrap(
        await fetchClient.POST(`${monthPath}/close`, {
          params: {
            path: {
              realm_id: realmId,
              household_id: householdId,
              account_id: accountId,
              booking_month: month,
            },
          },
          body: {
            statement_balance: { amount: statementBalance, currency },
            ...(countedOn === undefined ? {} : { counted_on: countedOn }),
          },
        }),
      ),
    onSuccess: refetch,
  });
}

export function useReopenMonth(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { fetchClient } = useApi();
  const refetch = useRefetchAccountReads(householdId, accountId);
  return useMutation({
    mutationFn: async (month: string) =>
      unwrap(
        await fetchClient.POST(`${monthPath}/reopen`, {
          params: {
            path: {
              realm_id: realmId,
              household_id: householdId,
              account_id: accountId,
              booking_month: month,
            },
          },
        }),
      ),
    onSettled: refetch,
  });
}
