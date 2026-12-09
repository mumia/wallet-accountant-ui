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

  it("lands in the Realm for a Realm Invitation, remembered as the last Realm", () => {
    expect(landAfterRedemption({ realm: realm(false) })).toEqual({
      to: "/realms/$realmId",
      params: { realmId: "r-1" },
    });
    expect(readLastLocation()).toEqual({ lastRealmId: "r-1", householdByRealm: {} });
  });

  it("lands an Operator made by a bootstrap or recovery code in the Realm, until Realm settings exist", () => {
    expect(landAfterRedemption({ realm: realm(true) })).toEqual({
      to: "/realms/$realmId",
      params: { realmId: "r-1" },
    });
    expect(readLastLocation()).toEqual({ lastRealmId: "r-1", householdByRealm: {} });
  });

  it("keeps the Household already remembered in a Realm a code lands in", () => {
    landAfterRedemption({ realm: realm(false), household });
    landAfterRedemption({ realm: realm(true) });

    expect(readLastLocation()).toEqual({
      lastRealmId: "r-1",
      householdByRealm: { "r-1": "h-1" },
    });
  });
});
