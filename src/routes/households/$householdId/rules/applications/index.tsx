import { createFileRoute } from "@tanstack/react-router";

import { ruleApplicationsQuery, rulesQuery } from "../../../../../components/rules";
import { RuleApplicationsTab } from "../../../../../features/rules/rule-applications-tab";
import { ruleApplicationsSearch } from "../../../../../lib/search";

export const Route = createFileRoute("/households/$householdId/rules/applications/")({
  validateSearch: ruleApplicationsSearch,
  loader: ({ context: { api, fetchClient, queryClient }, params: { householdId } }) =>
    Promise.all([
      queryClient.query(ruleApplicationsQuery(fetchClient, householdId)),
      // Rules by name, deleted ones not among them.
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
    ]),
  component: function RuleApplications() {
    const { householdId } = Route.useParams();
    const { rule_id } = Route.useSearch();
    return <RuleApplicationsTab householdId={householdId} ruleId={rule_id} />;
  },
});
