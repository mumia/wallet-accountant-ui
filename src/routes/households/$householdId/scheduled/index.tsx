import { createFileRoute } from "@tanstack/react-router";

import { ScheduledPage } from "../../../../features/scheduled/scheduled-page";
import { scheduledTransactionsQuery } from "../../../../features/scheduled/scheduled-query";
import { scheduledSearch } from "../../../../lib/search";

export const Route = createFileRoute("/households/$householdId/scheduled/")({
  validateSearch: scheduledSearch,
  loaderDeps: ({ search: { account } }) => ({ account }),
  loader: ({
    context: { api, fetchClient, queryClient },
    params: { householdId },
    deps: { account },
  }) =>
    Promise.all([
      queryClient.query(scheduledTransactionsQuery(fetchClient, householdId, account)),
      // The list names each term's Category.
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
    ]),
  component: function Scheduled() {
    const { householdId } = Route.useParams();
    const search = Route.useSearch();
    return <ScheduledPage householdId={householdId} search={search} />;
  },
});
