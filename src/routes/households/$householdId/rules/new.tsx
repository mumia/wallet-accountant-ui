import { createFileRoute } from "@tanstack/react-router";

import { rulesQuery } from "../../../../components/rules";
import { RuleForm } from "../../../../features/rules/rule-form";

export const Route = createFileRoute("/households/$householdId/rules/new")({
  // The preview step names Rules.
  loader: ({ context: { api, fetchClient, queryClient }, params: { householdId } }) =>
    Promise.all([
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
      queryClient.query(rulesQuery(fetchClient, householdId)),
    ]),
  component: function NewRule() {
    const { householdId } = Route.useParams();
    return <RuleForm householdId={householdId} />;
  },
});
