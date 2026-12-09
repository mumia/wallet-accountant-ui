import { Outlet, createFileRoute } from "@tanstack/react-router";

import { errorStatus } from "../../../api/problem";
import { HouseholdError, NotAMemberError } from "../../../features/shell/not-a-member";
import { RealmIdProvider } from "../../../lib/realm-id";

// Everything in a Realm (realms spec, "Routes"). A Realm the User isn't
// admitted to answers 404, which shows Not-a-member for now.
export const Route = createFileRoute("/realms/$realmId")({
  loader: async ({ context: { api, queryClient }, params: { realmId } }) => {
    try {
      await queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}", { params: { path: { realm_id: realmId } } }),
      );
    } catch (error) {
      if (errorStatus(error) === 404) {
        throw new NotAMemberError(realmId);
      }
      throw error;
    }
  },
  errorComponent: HouseholdError,
  component: function RealmLayout() {
    const { realmId } = Route.useParams();
    return (
      <RealmIdProvider value={realmId}>
        <Outlet />
      </RealmIdProvider>
    );
  },
});
