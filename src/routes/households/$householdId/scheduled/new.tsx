import { createFileRoute } from "@tanstack/react-router";

import { ScheduledForm } from "../../../../features/scheduled/scheduled-form";
import { newScheduledSearch } from "../../../../lib/search";

export const Route = createFileRoute("/households/$householdId/scheduled/new")({
  // Add from a list filtered by an Account starts on that Account.
  validateSearch: newScheduledSearch,
  loader: ({ context: { api, queryClient }, params: { householdId } }) =>
    Promise.all([
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
      // The Account currency's decimal places.
      queryClient.query(api.queryOptions("get", "/currencies")),
    ]),
  component: function NewScheduled() {
    const { householdId } = Route.useParams();
    const { account } = Route.useSearch();
    return <ScheduledForm householdId={householdId} accountId={account} />;
  },
});
