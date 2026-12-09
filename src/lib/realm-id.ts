import { createContext, use } from "react";

const RealmId = createContext<string | null>(null);

/**
 * The Realm the screen is in (realms spec, "Routes"): every Household call and
 * link carries it. The Realm's layout route provides it, so a Household's
 * screens keep taking only the Household's ID.
 */
export const RealmIdProvider = RealmId;

export function useRealmId(): string {
  const realmId = use(RealmId);
  if (realmId === null) {
    throw new Error("useRealmId needs the Realm layout's RealmIdProvider");
  }
  return realmId;
}
