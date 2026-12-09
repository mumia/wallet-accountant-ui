import { createFileRoute } from "@tanstack/react-router";

import { CategoriesPage } from "../../../../../features/categories/categories-page";

export const Route = createFileRoute("/realms/$realmId/households/$householdId/categories")({
  loader: ({ context: { api, queryClient }, params: { realmId, householdId } }) =>
    queryClient.query(
      api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/categories", {
        params: { path: { realm_id: realmId, household_id: householdId } },
      }),
    ),
  component: function Categories() {
    const { householdId } = Route.useParams();
    return <CategoriesPage householdId={householdId} />;
  },
});
