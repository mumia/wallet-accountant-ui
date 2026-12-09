import { createFileRoute } from "@tanstack/react-router";

import { forecastQuery } from "../../../../../../features/forecast/forecast-query";
import { ForecastTab } from "../../../../../../features/forecast/forecast-tab";
import { defaultPeriod, untilParam } from "../../../../../../features/scheduled/occurrences-model";
import { ScheduledPage, tabOf } from "../../../../../../features/scheduled/scheduled-page";
import {
  householdOccurrencesQuery,
  scheduledTransactionsQuery,
} from "../../../../../../features/scheduled/scheduled-query";
import { todayUtc } from "../../../../../../lib/date";
import { scheduledSearch } from "../../../../../../lib/search";

export const Route = createFileRoute("/realms/$realmId/households/$householdId/scheduled/")({
  validateSearch: scheduledSearch,
  loaderDeps: ({ search: { tab, until, account } }) => ({ tab, until, account }),
  loader: ({
    context: { api, fetchClient, queryClient },
    params: { realmId, householdId },
    deps: { tab, until, account },
  }) =>
    Promise.all([
      ...(tabOf({ tab }) === "forecast"
        ? [queryClient.query(forecastQuery(api, realmId, householdId))]
        : []),
      ...(tabOf({ tab }) === "occurrences"
        ? [
            queryClient.query(
              householdOccurrencesQuery(
                api,
                realmId,
                householdId,
                untilParam(until ?? defaultPeriod, todayUtc()),
              ),
            ),
            // Each Occurrence's window and terms, for Pick a Transaction.
            queryClient.query(scheduledTransactionsQuery(fetchClient, realmId, householdId)),
          ]
        : tabOf({ tab }) === "scheduled-transactions"
          ? [
              queryClient.query(
                scheduledTransactionsQuery(fetchClient, realmId, householdId, account),
              ),
            ]
          : []),
      // The list names each term's Category.
      queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/categories", {
          params: { path: { realm_id: realmId, household_id: householdId } },
        }),
      ),
    ]),
  component: function Scheduled() {
    const { householdId } = Route.useParams();
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
      <ScheduledPage
        householdId={householdId}
        search={search}
        forecast={
          <ForecastTab
            householdId={householdId}
            accountId={search.forecast_account}
            onAccount={(forecastAccount) => {
              void navigate({
                search: (previous) => ({
                  ...previous,
                  tab: "forecast",
                  forecast_account: forecastAccount,
                }),
              });
            }}
          />
        }
      />
    );
  },
});
