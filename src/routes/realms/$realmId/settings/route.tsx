import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { errorStatus } from "../../../../api/problem";
import { RealmSettingsShell } from "../../../../features/shell/realm-settings-shell";
import { HouseholdError, NotAMemberError } from "../../../../features/shell/not-a-member";

// Realm settings (realms spec, "Realm settings: Gating"): Operators only, per
// `listRealms`. Anyone else, by link or address, goes to the Realm, which says
// so if they aren't admitted to it either.
export const Route = createFileRoute("/realms/$realmId/settings")({
  beforeLoad: async ({ context: { api, queryClient }, params: { realmId } }) => {
    const realms = await queryClient.query(api.queryOptions("get", "/realms"));
    if (realms.items.find(({ id }) => id === realmId)?.is_operator !== true) {
      throw redirect({ to: "/realms/$realmId", params: { realmId }, replace: true });
    }
  },
  loader: async ({ context: { api, queryClient }, params: { realmId } }) => {
    // For the shell's Household switcher and Back to {Household}.
    try {
      await queryClient.query(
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
  },
  errorComponent: HouseholdError,
  component: function RealmSettingsLayout() {
    return (
      <RealmSettingsShell>
        <Outlet />
      </RealmSettingsShell>
    );
  },
});
