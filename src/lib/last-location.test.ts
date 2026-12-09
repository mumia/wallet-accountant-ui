import { beforeEach, describe, expect, it } from "vitest";

import {
  forgetLastHousehold,
  forgetRealm,
  readLastLocation,
  saveLastLocation,
} from "./last-location";

const key = "wallet-accountant.last-location";
const oldKey = "wallet-accountant.last-household";

const blocked = (): Storage => {
  throw new DOMException("Blocked", "SecurityError");
};

beforeEach(() => {
  window.localStorage.clear();
});

describe("the last location", () => {
  it("is empty when nothing was saved", () => {
    expect(readLastLocation()).toEqual({ householdByRealm: {} });
  });

  it("is empty when what was saved is malformed", () => {
    for (const saved of ["not json", "null", "[]", '"r-1"', '{"householdByRealm":3}']) {
      window.localStorage.setItem(key, saved);
      expect(readLastLocation()).toEqual({ householdByRealm: {} });
    }
    window.localStorage.setItem(key, '{"lastRealmId":7,"householdByRealm":{"r-1":"h-1","r-2":3}}');
    expect(readLastLocation()).toEqual({ householdByRealm: { "r-1": "h-1" } });
  });

  it("remembers the last Realm, and the last Household in each Realm", () => {
    saveLastLocation("r-1", "h-1");
    saveLastLocation("r-2", "h-2");
    saveLastLocation("r-1");

    expect(readLastLocation()).toEqual({
      lastRealmId: "r-1",
      householdByRealm: { "r-1": "h-1", "r-2": "h-2" },
    });
  });

  it("forgets a Household only when it's the one remembered in its Realm", () => {
    saveLastLocation("r-1", "h-1");

    forgetLastHousehold("r-1", "h-2");
    expect(readLastLocation().householdByRealm).toEqual({ "r-1": "h-1" });

    forgetLastHousehold("r-1", "h-1");
    expect(readLastLocation()).toEqual({ lastRealmId: "r-1", householdByRealm: {} });
  });

  it("forgets a Realm with its Household", () => {
    saveLastLocation("r-2", "h-2");
    saveLastLocation("r-1", "h-1");

    forgetRealm("r-2");
    expect(readLastLocation()).toEqual({ lastRealmId: "r-1", householdByRealm: { "r-1": "h-1" } });

    forgetRealm("r-1");
    expect(readLastLocation()).toEqual({ householdByRealm: {} });
  });

  it("never reads the old last Household, and deletes it", () => {
    window.localStorage.setItem(oldKey, "h-1");

    expect(readLastLocation()).toEqual({ householdByRealm: {} });
    expect(window.localStorage.getItem(oldKey)).toBeNull();
  });

  it("is empty, without an error, when storage is blocked", () => {
    expect(() => {
      saveLastLocation("r-1", "h-1", blocked);
      forgetLastHousehold("r-1", "h-1", blocked);
      forgetRealm("r-1", blocked);
    }).not.toThrow();
    expect(readLastLocation(blocked)).toEqual({ householdByRealm: {} });
  });
});
