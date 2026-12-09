import { createFileRoute, redirect } from "@tanstack/react-router";

import { errorStatus } from "../../../api/problem";
import { EmptyRealmPage } from "../../../features/first-run/empty-realm-page";
import { HouseholdError, NotAMemberError } from "../../../features/shell/not-a-member";
import { readLastLocation } from "../../../lib/last-location";

// A Realm's index (realms spec, "Routes"): the Household last opened in it if
// it's still listed, else the first; with none, the empty state.
export const Route = createFileRoute("/realms/$realmId/")({
  beforeLoad: async ({ context: { api, queryClient }, params: { realmId } }) => {
    let households;
    try {
      households = await queryClient.query(
        api.queryOptions("get", "/realms/{realm_id}/households", {
          params: { path: { realm_id: realmId } },
        }),
      );
    } catch (error) {
      if (errorStatus(error) === 404) {
        throw new NotAMemberError(realmId);
      }
      throw error;
    }
    const last = readLastLocation().householdByRealm[realmId];
    const household =
      households.items.find(({ household_id }) => household_id === last) ?? households.items[0];
    if (household !== undefined) {
      throw redirect({
        to: "/realms/$realmId/households/$householdId",
        params: { realmId, householdId: household.household_id },
        replace: true,
      });
    }
  },
  errorComponent: HouseholdError,
  component: EmptyRealmPage,
});
