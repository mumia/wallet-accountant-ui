import { createFileRoute } from "@tanstack/react-router";

import { errorStatus } from "../../../../../api/problem";
import { MembersPage } from "../../../../../features/members/members-page";
import { HouseholdError, NotAMemberError } from "../../../../../features/shell/not-a-member";

export const Route = createFileRoute("/realms/$realmId/households/$householdId/members")({
  loader: async ({ context: { api, queryClient }, params: { realmId, householdId } }) => {
    // Marks your own row; the screen shows without it when it fails.
    queryClient.query(api.queryOptions("get", "/me")).catch(() => undefined);
    try {
      await queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/members", {
          params: { path: { realm_id: realmId, household_id: householdId } },
        }),
      );
    } catch (error) {
      // The members list is 404 only for someone who isn't a member (any more).
      if (errorStatus(error) === 404) {
        throw new NotAMemberError(realmId, householdId);
      }
      throw error;
    }
  },
  errorComponent: HouseholdError,
  component: function Members() {
    const { householdId } = Route.useParams();
    return <MembersPage householdId={householdId} />;
  },
});
