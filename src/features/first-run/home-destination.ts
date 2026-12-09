import type { QueryClient } from "@tanstack/react-query";

import type { Api } from "../../api/client";
import { isRegistrationRequired } from "../../api/problem";
import { readLastLocation, type LastLocation } from "../../lib/last-location";

export type HomeDestination =
  | { to: "/register" }
  | { to: "/realms/$realmId"; params: { realmId: string } }
  | {
      to: "/realms/$realmId/households/$householdId";
      params: { realmId: string; householdId: string };
    };

/**
 * Where `/` leads (realms spec, "Where the app sends you"): an identity
 * admitted to no Realm to `/register`; anyone else to the last Household they
 * opened in this browser, in the last Realm, if that Realm is still listed
 * (its route checks the Household), or else to the first Realm, whose index
 * chooses a Household. Any other failure is thrown for the route's error
 * screen.
 */
export async function homeDestination(
  { api, queryClient }: { api: Api["api"]; queryClient: QueryClient },
  { lastRealmId, householdByRealm }: LastLocation = readLastLocation(),
): Promise<HomeDestination> {
  let realms;
  try {
    realms = await queryClient.query(api.queryOptions("get", "/realms"));
  } catch (error) {
    if (isRegistrationRequired(error)) {
      return { to: "/register" };
    }
    throw error;
  }
  // No Admission means Unregistered, so the list is never empty.
  const realm = realms.items.find(({ id }) => id === lastRealmId) ?? realms.items[0];
  if (realm === undefined) {
    return { to: "/register" };
  }
  const householdId = householdByRealm[realm.id];
  return realm.id === lastRealmId && householdId !== undefined
    ? {
        to: "/realms/$realmId/households/$householdId",
        params: { realmId: realm.id, householdId },
      }
    : { to: "/realms/$realmId", params: { realmId: realm.id } };
}
