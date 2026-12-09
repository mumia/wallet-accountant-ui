// The one Account read the Account area's routes share, and what the writes
// that change an Account's months read again.
import { useQueryClient } from "@tanstack/react-query";
import { notFound, redirect } from "@tanstack/react-router";

import type { Api } from "../api/client";
import { errorStatus } from "../api/problem";
import type { components } from "../api/schema.gen";
import type { QueryClient } from "@tanstack/react-query";
import { useRealmId } from "./realm-id";

/** A cash Account, kept by hand: it has no statements, Connections or rows To review. */
export const isCash = (account: { kind: components["schemas"]["AccountKind"] }) =>
  account.kind === "CASH";

/**
 * Whether a cash Account's Opening count can still be corrected: only while its
 * open month is the start date's month (cash-accounts-and-transfers spec,
 * "Correct opening count…").
 */
export const canCorrectOpeningCount = (
  account: Pick<components["schemas"]["Account"], "kind" | "start_date" | "open_month">,
) => isCash(account) && account.open_month === account.start_date.slice(0, 7);

/** `GET …/accounts/{id}` through the cache; a 404 is "not found". */
export async function loadAccount(
  { api, queryClient }: { api: Api["api"]; queryClient: QueryClient },
  realmId: string,
  householdId: string,
  accountId: string,
) {
  try {
    return await queryClient.query(
      api.queryOptions(
        "get",
        "/realms/{realm_id}/households/{household_id}/accounts/{account_id}",
        {
          params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
        },
      ),
    );
  } catch (error) {
    if (errorStatus(error) === 404) {
      throw notFound();
    }
    throw error;
  }
}

/**
 * For a statement-only route (To review, Statement imports, Connections): a
 * cash Account has none of them, so it goes to its Transactions instead.
 */
export async function redirectCashAccount(
  context: { api: Api["api"]; queryClient: QueryClient },
  params: { realmId: string; householdId: string; accountId: string },
) {
  const account = await loadAccount(context, params.realmId, params.householdId, params.accountId);
  if (isCash(account)) {
    throw redirect({
      to: "/realms/$realmId/households/$householdId/accounts/$accountId/transactions",
      params: {
        realmId: params.realmId,
        householdId: params.householdId,
        accountId: params.accountId,
      },
      replace: true,
    });
  }
}

/**
 * What a Month close, a Reopen or a Reverse changes (spec, "Freshness"): the
 * months, the Account (its open month and counts), the Accounts list, and the
 * lists that lock by the month: Imported transactions and Statement imports.
 */
export function useRefetchAccountReads(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const queryClient = useQueryClient();
  return () => refetchAccountReads(queryClient, realmId, householdId, accountId);
}

/** `useRefetchAccountReads` for any Account, such as a Transfer's Counterpart. */
export function refetchAccountReads(
  queryClient: QueryClient,
  realmId: string,
  householdId: string,
  accountId: string,
) {
  const account = {
    params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
  };
  const accountPath = "/realms/{realm_id}/households/{household_id}/accounts/{account_id}";
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ["get", `${accountPath}/months`, account] }),
    queryClient.invalidateQueries({
      queryKey: ["get", `${accountPath}/months/{booking_month}`],
    }),
    queryClient.invalidateQueries({ queryKey: ["get", accountPath, account] }),
    queryClient.invalidateQueries({
      queryKey: [
        "get",
        "/realms/{realm_id}/households/{household_id}/accounts",
        { params: { path: { realm_id: realmId, household_id: householdId } } },
      ],
    }),
    queryClient.invalidateQueries({
      queryKey: ["get", `${accountPath}/imported-transactions`, account],
    }),
    queryClient.invalidateQueries({
      queryKey: [
        "get",
        "/realms/{realm_id}/households/{household_id}/connections/{connection_id}/statement-imports",
      ],
    }),
  ]);
}
