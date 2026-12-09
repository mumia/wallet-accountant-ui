import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { createApi } from "../../api/client";
import type { LastLocation } from "../../lib/last-location";
import { neighbourRealm, seededHousehold, seededRealm } from "../../mocks/db";
import { http } from "../../mocks/http";
import { mockDb, server } from "../../test/server";
import { homeDestination } from "./home-destination";

const nowhere: LastLocation = { householdByRealm: {} };

function destination(lastLocation: LastLocation = nowhere) {
  const { api } = createApi({ baseUrl: "/api" });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return homeDestination({ api, queryClient }, lastLocation);
}

describe("homeDestination", () => {
  it("sends someone admitted to no Realm to /register", async () => {
    mockDb.reset("new-user");

    await expect(destination()).resolves.toEqual({ to: "/register" });
  });

  it("goes back to the last Household, in the last Realm", async () => {
    mockDb.reset("multi-realm");

    await expect(
      destination({
        lastRealmId: neighbourRealm.id,
        householdByRealm: {
          [seededRealm.id]: seededHousehold.household_id,
          [neighbourRealm.id]: "h-2",
        },
      }),
    ).resolves.toEqual({
      to: "/realms/$realmId/households/$householdId",
      params: { realmId: neighbourRealm.id, householdId: "h-2" },
    });
  });

  it("leaves the last Realm's index to choose a Household when none is remembered there", async () => {
    mockDb.reset("multi-realm");

    await expect(
      destination({
        lastRealmId: neighbourRealm.id,
        householdByRealm: { [seededRealm.id]: seededHousehold.household_id },
      }),
    ).resolves.toEqual({ to: "/realms/$realmId", params: { realmId: neighbourRealm.id } });
  });

  it("goes to the first Realm when the last one is no longer listed, or there is none", async () => {
    await expect(
      destination({
        lastRealmId: neighbourRealm.id,
        householdByRealm: { [neighbourRealm.id]: "h-2" },
      }),
    ).resolves.toEqual({ to: "/realms/$realmId", params: { realmId: seededRealm.id } });
    await expect(destination()).resolves.toEqual({
      to: "/realms/$realmId",
      params: { realmId: seededRealm.id },
    });
  });

  it("throws any other failure for the error screen", async () => {
    server.use(
      http.get("/realms", ({ response }) =>
        response(403).json({ type: "about:blank", title: "Forbidden", status: 403 }),
      ),
    );

    await expect(destination()).rejects.toMatchObject({ status: 403 });
  });
});
