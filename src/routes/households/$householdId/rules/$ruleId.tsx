import { createFileRoute, notFound } from "@tanstack/react-router";

import { errorStatus } from "../../../../api/problem";
import { rulesQuery } from "../../../../components/rules";
import { RuleForm } from "../../../../features/rules/rule-form";
import { ruleSearch } from "../../../../lib/search";

export const Route = createFileRoute("/households/$householdId/rules/$ruleId")({
  validateSearch: ruleSearch,
  loader: async ({
    context: { api, fetchClient, queryClient },
    params: { householdId, ruleId },
  }) => {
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
      // The preview step names Rules.
      queryClient.query(rulesQuery(fetchClient, householdId)),
    ]);
    return rule;
  },
  component: function EditRule() {
    const { householdId } = Route.useParams();
    const rule = Route.useLoaderData();
    const { enable } = Route.useSearch();
    return (
      <RuleForm
        key={rule.rule_id}
        householdId={householdId}
        rule={rule}
        applyOnEnable={enable === true}
      />
    );
  },
});
