import { createFileRoute } from "@tanstack/react-router";

import { budgetsQuery } from "../../../../../lib/budget-query";
import { BudgetsPage } from "../../../../../features/budgets/budgets-page";
import { monthOf } from "../../../../../lib/month";
import { budgetsSearch } from "../../../../../lib/search";
import { yearText } from "../../../../../features/budgets/view-search";

export const Route = createFileRoute("/realms/$realmId/households/$householdId/budgets")({
  validateSearch: budgetsSearch,
  loaderDeps: ({ search: { tab, month, year } }) => ({ tab, month, year }),
  loader: ({
    context: { api, fetchClient, queryClient },
    params: { realmId, householdId },
    deps: { tab, month, year },
  }) =>
    Promise.all([
      // The Month tab's month; it opens on the current one.
      tab === undefined || tab === "month"
        ? queryClient.query(
            api.queryOptions(
              "get",
              "/realms/{realm_id}/households/{household_id}/budget-months/{month}",
              {
                params: {
                  path: {
                    realm_id: realmId,
                    household_id: householdId,
                    month: month ?? monthOf(new Date()),
                  },
                },
              },
            ),
          )
        : undefined,
      // The Year tab's year; the current one unless chosen.
      tab === "year"
        ? queryClient.query(
            api.queryOptions(
              "get",
              "/realms/{realm_id}/households/{household_id}/budget-years/{year}",
              {
                params: {
                  path: {
                    realm_id: realmId,
                    household_id: householdId,
                    year: yearText(year ?? new Date().getFullYear()),
                  },
                },
              },
            ),
          )
        : undefined,
      queryClient.query(budgetsQuery(fetchClient, realmId, householdId)),
      queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/categories", {
          params: { path: { realm_id: realmId, household_id: householdId } },
        }),
      ),
    ]),
  component: function Budgets() {
    const { householdId } = Route.useParams();
    const search = Route.useSearch();
    return <BudgetsPage householdId={householdId} search={search} />;
  },
});
