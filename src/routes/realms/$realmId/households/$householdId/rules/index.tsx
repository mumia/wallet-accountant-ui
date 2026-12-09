import { createFileRoute } from "@tanstack/react-router";

import { rulesQuery } from "../../../../../../components/rules";
import { RulesPage } from "../../../../../../features/rules/rules-page";

export const Route = createFileRoute("/realms/$realmId/households/$householdId/rules/")({
  loader: ({ context: { api, fetchClient, queryClient }, params: { realmId, householdId } }) =>
    Promise.all([
      queryClient.query(rulesQuery(fetchClient, realmId, householdId)),
      queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/categories", {
          params: { path: { realm_id: realmId, household_id: householdId } },
        }),
      ),
    ]),
  component: function Rules() {
    const { householdId } = Route.useParams();
    return <RulesPage householdId={householdId} />;
  },
});
