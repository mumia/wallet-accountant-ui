import type { components } from "../../api/schema.gen";
import { saveLastLocation } from "../../lib/last-location";

type Redemption = components["schemas"]["Redemption"];

export type RedemptionDestination =
  | { to: "/realms/$realmId"; params: { realmId: string } }
  | {
      to: "/realms/$realmId/households/$householdId";
      params: { realmId: string; householdId: string };
    };

/**
 * Where a redeemed code lands (realms spec, "Redeeming codes"), saved as the
 * last location first: an Invitation to a Household in that Household, any
 * other in its Realm. A bootstrap or recovery code, which makes an Operator,
 * lands in the Realm too until Realm settings exist (ticket 06).
 */
export function landAfterRedemption({ realm, household }: Redemption): RedemptionDestination {
  saveLastLocation(realm.id, household?.household_id);
  return household === undefined
    ? { to: "/realms/$realmId", params: { realmId: realm.id } }
    : {
        to: "/realms/$realmId/households/$householdId",
        params: { realmId: realm.id, householdId: household.household_id },
      };
}
