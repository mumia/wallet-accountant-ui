import { createFileRoute } from "@tanstack/react-router";

import { budgetsQuery } from "../../../features/budgets/budget-query";
import { BudgetsPage } from "../../../features/budgets/budgets-page";
import { budgetsSearch } from "../../../lib/search";

export const Route = createFileRoute("/households/$householdId/budgets")({
  validateSearch: budgetsSearch,
  loader: ({ context: { api, fetchClient, queryClient }, params: { householdId } }) =>
    Promise.all([
      queryClient.query(budgetsQuery(fetchClient, householdId)),
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
    ]),
  component: function Budgets() {
    const { householdId } = Route.useParams();
    const search = Route.useSearch();
    return <BudgetsPage householdId={householdId} search={search} />;
  },
});
