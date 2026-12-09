import { createFileRoute, notFound } from "@tanstack/react-router";

import { errorStatus } from "../../../../../../api/problem";
import { todayUtc } from "../../../../../../lib/date";
import { scheduledTransactionSearch } from "../../../../../../lib/search";
import {
  ScheduledDetail,
  ScheduledGone,
} from "../../../../../../features/scheduled/scheduled-detail";
import { occurrenceRange } from "../../../../../../features/scheduled/scheduled-detail-model";
import {
  scheduledOccurrencesQuery,
  scheduledTransactionQuery,
} from "../../../../../../features/scheduled/scheduled-query";

export const Route = createFileRoute(
  "/realms/$realmId/households/$householdId/scheduled/$scheduledTransactionId",
)({
  validateSearch: scheduledTransactionSearch,
  loaderDeps: ({ search: { from } }) => ({ from }),
  loader: async ({
    context: { api, queryClient },
    params: { realmId, householdId, scheduledTransactionId },
    deps: { from },
  }) => {
    const range = occurrenceRange(from, todayUtc());
    await Promise.all([
      // A deleted one is 404.
      queryClient
        .query(scheduledTransactionQuery(api, realmId, householdId, scheduledTransactionId))
        .catch((error: unknown) => {
          if (errorStatus(error) === 404) {
            throw notFound();
          }
          throw error;
        }),
      queryClient.query(
        scheduledOccurrencesQuery(api, realmId, householdId, scheduledTransactionId, {
          from: range.fromDate,
          until: range.untilDate,
        }),
      ),
      // Its terms name their Category; the Change dialog picks one.
      queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/categories", {
          params: { path: { realm_id: realmId, household_id: householdId } },
        }),
      ),
      // The Account currency's decimal places.
      queryClient.query(api.queryOptions("get", "/currencies")),
    ]);
  },
  notFoundComponent: function Gone() {
    const { householdId } = Route.useParams();
    return <ScheduledGone householdId={householdId} />;
  },
  component: function ScheduledTransaction() {
    const { householdId, scheduledTransactionId } = Route.useParams();
    const { from } = Route.useSearch();
    return (
      <ScheduledDetail
        key={scheduledTransactionId}
        householdId={householdId}
        scheduledTransactionId={scheduledTransactionId}
        from={from}
      />
    );
  },
});
