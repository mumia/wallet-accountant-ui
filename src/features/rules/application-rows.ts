// The rows a Rule application's items name. Items carry no date, amount or
// party, and the contract reads no Transaction or Imported transaction by ID,
// so the items page reads every Imported transaction of the Household's
// statement Accounts once and looks each item up in them (rules-and-
// suggestions ticket 06, decided 2026-12-01).
import { queryOptions, useQuery } from "@tanstack/react-query";

import type { Api } from "../../api/client";
import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";
import { isCash } from "../../lib/account-query";
import { useRealmId } from "../../lib/realm-id";

type ImportedTransaction = components["schemas"]["ImportedTransaction"];

const path =
  "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/imported-transactions";
const pageSize = 200;

/**
 * Every Imported transaction of the Household's statement Accounts, in any
 * state, by ID: a row an undo skipped as no longer Accepted is among them
 * too. Its key starts as the To review listings' do, so every Rule write
 * reads it again.
 */
function importedRowsQuery(
  fetchClient: Api["fetchClient"],
  realmId: string,
  householdId: string,
  accountIds: string[],
) {
  return queryOptions({
    queryKey: [
      "get",
      path,
      { params: { path: { realm_id: realmId, household_id: householdId } } },
      "every-row",
      accountIds,
    ],
    queryFn: async () => {
      const perAccount = await Promise.all(
        accountIds.map(async (accountId) => {
          const rows: ImportedTransaction[] = [];
          let cursor: string | undefined;
          do {
            const page = unwrap(
              await fetchClient.GET(path, {
                params: {
                  path: { realm_id: realmId, household_id: householdId, account_id: accountId },
                  query: { limit: pageSize, ...(cursor === undefined ? {} : { cursor }) },
                },
              }),
            );
            rows.push(...page.items);
            cursor = page.next_cursor;
          } while (cursor !== undefined);
          return rows;
        }),
      );
      return new Map(perAccount.flat().map((row) => [row.imported_transaction_id, row]));
    },
  });
}

/** `importedRowsQuery` for the Household's statement Accounts. */
export function useImportedRowsById(householdId: string) {
  const realmId = useRealmId();
  const { api, fetchClient } = useApi();
  // The shell has read them.
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    {
      params: { path: { realm_id: realmId, household_id: householdId } },
    },
  );
  const statementAccounts = accounts.items
    .filter((account) => !isCash(account))
    .map(({ account_id }) => account_id);
  return useQuery(importedRowsQuery(fetchClient, realmId, householdId, statementAccounts));
}
