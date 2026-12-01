import { createFileRoute } from "@tanstack/react-router";

import { RuleForm } from "../../../../features/rules/rule-form";

export const Route = createFileRoute("/households/$householdId/rules/new")({
  loader: ({ context: { api, queryClient }, params: { householdId } }) =>
    queryClient.query(
      api.queryOptions("get", "/households/{household_id}/categories", {
        params: { path: { household_id: householdId } },
      }),
    ),
  component: function NewRule() {
    const { householdId } = Route.useParams();
    return <RuleForm householdId={householdId} />;
  },
});
