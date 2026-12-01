import { createFileRoute } from "@tanstack/react-router";

import { rulesQuery } from "../../../../components/rules";
import { RulesPage } from "../../../../features/rules/rules-page";

export const Route = createFileRoute("/households/$householdId/rules/")({
  loader: ({ context: { api, fetchClient, queryClient }, params: { householdId } }) =>
    Promise.all([
      queryClient.query(rulesQuery(fetchClient, householdId)),
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
    ]),
  component: function Rules() {
    const { householdId } = Route.useParams();
    return <RulesPage householdId={householdId} />;
  },
});
