import { createFileRoute, notFound } from "@tanstack/react-router";

import { errorStatus } from "../../../../api/problem";
import { RuleForm } from "../../../../features/rules/rule-form";

export const Route = createFileRoute("/households/$householdId/rules/$ruleId")({
  loader: async ({ context: { api, queryClient }, params: { householdId, ruleId } }) => {
    const [, rule] = await Promise.all([
      queryClient.query(
        api.queryOptions("get", "/households/{household_id}/categories", {
          params: { path: { household_id: householdId } },
        }),
      ),
      // Read fresh, so the form starts from the Rule as it is now; a deleted one is 404.
      queryClient
        .query({
          ...api.queryOptions("get", "/households/{household_id}/rules/{rule_id}", {
            params: { path: { household_id: householdId, rule_id: ruleId } },
          }),
          staleTime: 0,
        })
        .catch((error: unknown) => {
          if (errorStatus(error) === 404) {
            throw notFound();
          }
          throw error;
        }),
    ]);
    return rule;
  },
  component: function EditRule() {
    const { householdId } = Route.useParams();
    const rule = Route.useLoaderData();
    return <RuleForm key={rule.rule_id} householdId={householdId} rule={rule} />;
  },
});
