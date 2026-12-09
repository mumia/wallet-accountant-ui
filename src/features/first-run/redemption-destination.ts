import type { components } from "../../api/schema.gen";
import { saveLastLocation } from "../../lib/last-location";

type Redemption = components["schemas"]["Redemption"];

export type RedemptionDestination =
  | { to: "/realms/$realmId"; params: { realmId: string } }
  | { to: "/realms/$realmId/settings/general"; params: { realmId: string } }
  | {
      to: "/realms/$realmId/households/$householdId";
      params: { realmId: string; householdId: string };
    };

/**
 * Where a redeemed code lands (realms spec, "Redeeming codes"), saved as the
 * last location first: an Invitation to a Household in that Household; a
 * bootstrap or recovery code, which makes an Operator, in Realm settings; a
 * Realm Invitation in its Realm.
 */
export function landAfterRedemption({ realm, household }: Redemption): RedemptionDestination {
  saveLastLocation(realm.id, household?.household_id);
  if (household !== undefined) {
    return {
      to: "/realms/$realmId/households/$householdId",
      params: { realmId: realm.id, householdId: household.household_id },
    };
  }
  return realm.is_operator
    ? { to: "/realms/$realmId/settings/general", params: { realmId: realm.id } }
    : { to: "/realms/$realmId", params: { realmId: realm.id } };
}
