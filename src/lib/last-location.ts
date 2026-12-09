// Where the User last was in this browser, so `/` goes back there (realms
// spec, "Where the app sends you"): the last Realm, and the last Household in
// each Realm. Like the appearance, storage may be missing or throw, and what it
// holds may be malformed; then it's empty, and `/` goes to the first Realm.
const storageKey = "wallet-accountant.last-location";
/** Before Realms: the last Household alone. It is never read, only deleted. */
const oldStorageKey = "wallet-accountant.last-household";

export interface LastLocation {
  lastRealmId?: string;
  /** The Household last opened in each Realm, by Realm ID. */
  householdByRealm: Record<string, string>;
}

type StorageSource = () => Storage;
const localStorage: StorageSource = () => window.localStorage;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parse(saved: string | null): LastLocation {
  let value: unknown;
  try {
    value = saved === null ? undefined : JSON.parse(saved);
  } catch {
    value = undefined;
  }
  if (!isRecord(value)) {
    return { householdByRealm: {} };
  }
  const householdByRealm: Record<string, string> = {};
  if (isRecord(value["householdByRealm"])) {
    for (const [realmId, householdId] of Object.entries(value["householdByRealm"])) {
      if (typeof householdId === "string") {
        householdByRealm[realmId] = householdId;
      }
    }
  }
  return typeof value["lastRealmId"] === "string"
    ? { lastRealmId: value["lastRealmId"], householdByRealm }
    : { householdByRealm };
}

/** `householdByRealm` without `realmId`'s entry. */
const without = (householdByRealm: Record<string, string>, realmId: string) =>
  Object.fromEntries(Object.entries(householdByRealm).filter(([id]) => id !== realmId));

function read(storage: Storage): LastLocation {
  storage.removeItem(oldStorageKey);
  return parse(storage.getItem(storageKey));
}

/** Changes the saved location; blocked storage remembers nothing. */
function update(source: StorageSource, change: (location: LastLocation) => LastLocation): void {
  try {
    const storage = source();
    storage.setItem(storageKey, JSON.stringify(change(read(storage))));
  } catch {
    // Blocked storage: `/` goes to the first Realm.
  }
}

export function readLastLocation(storage: StorageSource = localStorage): LastLocation {
  try {
    return read(storage());
  } catch {
    return { householdByRealm: {} };
  }
}

/** Remembers `realmId` as the last Realm and, when given, `householdId` as its last Household. */
export function saveLastLocation(
  realmId: string,
  householdId?: string,
  storage: StorageSource = localStorage,
): void {
  update(storage, ({ householdByRealm }) => ({
    lastRealmId: realmId,
    householdByRealm:
      householdId === undefined
        ? householdByRealm
        : { ...householdByRealm, [realmId]: householdId },
  }));
}

/**
 * Forgets `realmId`'s last Household when it's `householdId`, the one the User
 * lost access to or left, so `/` doesn't go back to it.
 */
export function forgetLastHousehold(
  realmId: string,
  householdId: string,
  storage: StorageSource = localStorage,
): void {
  update(storage, (location) => {
    if (location.householdByRealm[realmId] !== householdId) {
      return location;
    }
    return { ...location, householdByRealm: without(location.householdByRealm, realmId) };
  });
}

/** Forgets `realmId`, a Realm the User is no longer admitted to, and its last Household. */
export function forgetRealm(realmId: string, storage: StorageSource = localStorage): void {
  update(storage, ({ lastRealmId, householdByRealm }) => {
    const remaining = without(householdByRealm, realmId);
    return lastRealmId === undefined || lastRealmId === realmId
      ? { householdByRealm: remaining }
      : { lastRealmId, householdByRealm: remaining };
  });
}
