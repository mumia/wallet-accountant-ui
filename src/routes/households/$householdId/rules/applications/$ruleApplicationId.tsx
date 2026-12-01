import { createFileRoute, notFound } from "@tanstack/react-router";

import { ruleApplicationsQuery, rulesQuery } from "../../../../../components/rules";
import { RuleApplicationPage } from "../../../../../features/rules/rule-application-page";

export const Route = createFileRoute(
  "/households/$householdId/rules/applications/$ruleApplicationId",
)({
  loader: async ({
    context: { api, fetchClient, queryClient },
    params: { householdId, ruleApplicationId },
  }) => {
    const [applications] = await Promise.all([
      // The contract reads no Rule application by ID: it is found among them all.
      queryClient.query(ruleApplicationsQuery(fetchClient, householdId)),
      queryClient.query(rulesQuery(fetchClient, householdId)),
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/members", {
          params: { path: { household_id: householdId } },
        }),
      ),
    ]);
    if (
      !applications.some(({ rule_application_id }) => rule_application_id === ruleApplicationId)
    ) {
      throw notFound();
    }
  },
  component: function RuleApplicationItems() {
    const { householdId, ruleApplicationId } = Route.useParams();
    return <RuleApplicationPage householdId={householdId} applicationId={ruleApplicationId} />;
  },
});
