import { createFileRoute } from "@tanstack/react-router";

import { rulesQuery } from "../../../../../../components/rules";
import { RuleForm } from "../../../../../../features/rules/rule-form";
import { newRuleSearch } from "../../../../../../lib/search";

export const Route = createFileRoute("/realms/$realmId/households/$householdId/rules/new")({
  // Make a Rule from a row in To review opens the form pre-filled.
  validateSearch: newRuleSearch,
  // The preview step names Rules.
  loader: ({ context: { api, fetchClient, queryClient }, params: { realmId, householdId } }) =>
    Promise.all([
      queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/categories", {
          params: { path: { realm_id: realmId, household_id: householdId } },
        }),
      ),
      queryClient.query(rulesQuery(fetchClient, realmId, householdId)),
    ]),
  component: function NewRule() {
    const { householdId } = Route.useParams();
    const prefill = Route.useSearch();
    return <RuleForm householdId={householdId} prefill={prefill} />;
  },
});
