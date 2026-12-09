import { createFileRoute, redirect } from "@tanstack/react-router";

import { GettingStarted } from "../../../../../../../features/accounts/getting-started";
import { isCash, loadAccount } from "../../../../../../../lib/account-query";

// The getting-started checklist while the Account awaits its first Statement
// import; afterwards, and always for a cash Account, it opens on Transactions.
export const Route = createFileRoute(
  "/realms/$realmId/households/$householdId/accounts/$accountId/",
)({
  beforeLoad: async ({ context, params }) => {
    const account = await loadAccount(
      context,
      params.realmId,
      params.householdId,
      params.accountId,
    );
    if (isCash(account) || !account.awaiting_first_statement_import) {
      throw redirect({
        to: "/realms/$realmId/households/$householdId/accounts/$accountId/transactions",
        params,
        replace: true,
      });
    }
  },
  loader: ({ context: { api, queryClient }, params: { realmId, householdId, accountId } }) =>
    queryClient.query(
      api.queryOptions(
        "get",
        "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/connections",
        {
          params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
        },
      ),
    ),
  component: function Checklist() {
    const { householdId, accountId } = Route.useParams();
    return <GettingStarted householdId={householdId} accountId={accountId} />;
  },
});
