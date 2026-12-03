import { createFileRoute } from "@tanstack/react-router";

import { budgetsQuery } from "../../../features/budgets/budget-query";
import { BudgetsPage } from "../../../features/budgets/budgets-page";
import { monthOf } from "../../../lib/month";
import { budgetsSearch } from "../../../lib/search";

export const Route = createFileRoute("/households/$householdId/budgets")({
  validateSearch: budgetsSearch,
  loaderDeps: ({ search: { tab, month } }) => ({ tab, month }),
  loader: ({
    context: { api, fetchClient, queryClient },
    params: { householdId },
    deps: { tab, month },
  }) =>
    Promise.all([
      // The Month tab's month; it opens on the current one.
      tab === "plans"
        ? undefined
        : queryClient.query(
            api.queryOptions("get", "/households/{household_id}/budget-months/{month}", {
              params: { path: { household_id: householdId, month: month ?? monthOf(new Date()) } },
            }),
          ),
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
