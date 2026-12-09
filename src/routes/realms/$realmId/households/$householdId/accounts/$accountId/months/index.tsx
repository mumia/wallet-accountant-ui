import { createFileRoute } from "@tanstack/react-router";

import { MonthsTab } from "../../../../../../../../features/months/months-tab";

export const Route = createFileRoute(
  "/realms/$realmId/households/$householdId/accounts/$accountId/months/",
)({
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
  component: function Months() {
    const { householdId, accountId } = Route.useParams();
    return <MonthsTab householdId={householdId} accountId={accountId} />;
  },
});
