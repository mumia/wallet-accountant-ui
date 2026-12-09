import { createFileRoute } from "@tanstack/react-router";

import { TransactionsTab } from "../../../../../../../features/transactions/transactions-tab";
import { transactionsSearch } from "../../../../../../../lib/search";

export const Route = createFileRoute(
  "/realms/$realmId/households/$householdId/accounts/$accountId/transactions",
)({
  validateSearch: transactionsSearch,
  // The month field offers months from the months list.
  loader: ({ context: { api, queryClient }, params: { realmId, householdId, accountId } }) =>
    queryClient.query(
      api.queryOptions(
        "get",
        "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/months",
        {
          params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
        },
      ),
    ),
  component: function Transactions() {
    const { householdId, accountId } = Route.useParams();
    const { booking_month, uncategorised, in_transit, transaction_id } = Route.useSearch();
    return (
      <TransactionsTab
        householdId={householdId}
        accountId={accountId}
        bookingMonth={booking_month}
        uncategorised={uncategorised === true}
        inTransit={in_transit === true}
        highlighted={transaction_id}
      />
    );
  },
});
