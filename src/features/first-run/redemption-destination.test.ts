import { beforeEach, describe, expect, it } from "vitest";

import { readLastLocation } from "../../lib/last-location";
import { landAfterRedemption } from "./redemption-destination";

const realm = (is_operator: boolean) => ({ id: "r-1", name: "The Silvas", is_operator });
const household = { household_id: "h-1", name: "Home", base_currency: "EUR" };

beforeEach(() => {
  window.localStorage.clear();
});

describe("where a redemption lands", () => {
  it("lands in the Household joined, remembered as the last location", () => {
    expect(landAfterRedemption({ realm: realm(false), household })).toEqual({
      to: "/realms/$realmId/households/$householdId",
      params: { realmId: "r-1", householdId: "h-1" },
    });
    expect(readLastLocation()).toEqual({
      lastRealmId: "r-1",
      householdByRealm: { "r-1": "h-1" },
    });
  });

  it("lands in the Realm for a Realm Invitation, and for an Operator until Realm settings exist", () => {
    expect(landAfterRedemption({ realm: realm(false) })).toEqual({
      to: "/realms/$realmId",
      params: { realmId: "r-1" },
    });
    expect(landAfterRedemption({ realm: realm(true) })).toEqual({
      to: "/realms/$realmId",
      params: { realmId: "r-1" },
    });
    expect(readLastLocation()).toEqual({ lastRealmId: "r-1", householdByRealm: {} });
  });
});
