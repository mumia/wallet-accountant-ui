// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";
import {
  bootstrapRealmId,
  invitingHousehold,
  neighbourRealm,
  seededHousehold,
  seededRealm,
  withDemotion,
  withoutAdmission,
} from "./db";

const api = "http://localhost/api";

type RealmList = components["schemas"]["RealmList"];
type Redemption = components["schemas"]["Redemption"];

async function call(method: string, path: string, body?: unknown) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? undefined : JSON.parse(text)) as unknown };
}

const realms = async () => (await call("GET", "/realms")).body as RealmList;
const redeem = (invitation_code: string, realm_name?: string) =>
  call("POST", "/redemptions", {
    invitation_code,
    ...(realm_name === undefined ? {} : { realm_name }),
  });
const register = (invitation_code: string, realm_name?: string) =>
  call("POST", "/registrations", {
    invitation_code,
    display_name: "Ana",
    ...(realm_name === undefined ? {} : { realm_name }),
  });

const problem = (type: string) => expect.objectContaining({ type }) as unknown;

describe("GET /realms", () => {
  it("lists the caller's Realms in Admission order, with whether they're an Operator", async () => {
    expect(await realms()).toEqual({
      items: [{ id: seededRealm.id, name: seededRealm.name, is_operator: true }],
    });

    mockDb.reset("multi-realm");
    expect(await realms()).toEqual({
      items: [
        { id: seededRealm.id, name: seededRealm.name, is_operator: true },
        { id: neighbourRealm.id, name: neighbourRealm.name, is_operator: false },
      ],
    });

    mockDb.reset("member-only");
    expect((await realms()).items).toEqual([expect.objectContaining({ is_operator: false })]);
  });

  it("answers 403 registration-required to the Unregistered", async () => {
    mockDb.reset("new-user");

    expect(await call("GET", "/realms")).toEqual({
      status: 403,
      body: problem("/problems/registration-required"),
    });
  });
});

describe("GET /realms/{realm_id}", () => {
  it("answers a Realm the caller is admitted to", async () => {
    expect(await call("GET", `/realms/${seededRealm.id}`)).toEqual({
      status: 200,
      body: { id: seededRealm.id, name: seededRealm.name, is_operator: true },
    });
  });

  it("answers 404 for any other Realm, and every Realm to the Unregistered", async () => {
    expect((await call("GET", `/realms/${neighbourRealm.id}`)).status).toBe(404);
    expect((await call("GET", `/realms/${neighbourRealm.id}/households`)).status).toBe(404);

    mockDb.reset("new-user");
    expect((await call("GET", `/realms/${seededRealm.id}`)).status).toBe(404);
  });

  it("answers 404 for a Household of another Realm under this one", async () => {
    mockDb.reset("multi-realm");
    const flat = mockDb.read().realms[1]?.households[0]?.household_id ?? "";

    expect((await call("GET", `/realms/${neighbourRealm.id}/households/${flat}`)).status).toBe(200);
    expect((await call("GET", `/realms/${seededRealm.id}/households/${flat}`)).status).toBe(404);
  });
});

describe("POST /redemptions", () => {
  it("joins a Household with its code, landing in its Realm", async () => {
    const { status, body } = await redeem("JOIN-BEACH-2026");

    expect(status).toBe(201);
    expect(body).toEqual({
      realm: { id: seededRealm.id, name: seededRealm.name, is_operator: true },
      household: invitingHousehold,
    } satisfies Redemption);
    expect((await call("GET", `/realms/${seededRealm.id}/households`)).body).toMatchObject({
      items: [{}, {}, { name: invitingHousehold.name }],
    });
  });

  it("admits to a Realm with a Realm Invitation, not as an Operator", async () => {
    expect(await redeem("REALM-2026")).toEqual({
      status: 201,
      body: { realm: { id: neighbourRealm.id, name: neighbourRealm.name, is_operator: false } },
    });
    expect((await realms()).items.map(({ id }) => id)).toEqual([seededRealm.id, neighbourRealm.id]);
  });

  it("makes the redeemer an Operator with a recovery code", async () => {
    mockDb.reset("member-only");

    expect(await redeem("RECOVERY-2026")).toEqual({
      status: 201,
      body: { realm: { id: seededRealm.id, name: seededRealm.name, is_operator: true } },
    });
  });

  it("asks a bootstrap code for the Realm's name, then founds the Realm with it", async () => {
    expect(await redeem("BOOTSTRAP-2026")).toEqual({
      status: 422,
      body: problem("/problems/realm-name-required"),
    });
    expect(await redeem("BOOTSTRAP-2026", "  ")).toEqual({
      status: 422,
      body: problem("/problems/invalid-realm"),
    });
    // Neither refusal admits to the Realm or uses the code.
    expect((await realms()).items.map(({ id }) => id)).toEqual([seededRealm.id]);

    expect(await redeem("BOOTSTRAP-2026", " The Silvas ")).toEqual({
      status: 201,
      body: { realm: { id: bootstrapRealmId, name: "The Silvas", is_operator: true } },
    });
    expect((await redeem("BOOTSTRAP-2026", "Again")).body).toEqual(
      problem("/problems/invalid-invitation"),
    );
  });

  it("refuses a code that would do nothing, and leaves it unused", async () => {
    expect(await redeem("JOIN-HOME-2026")).toEqual({
      status: 409,
      body: problem("/problems/already-a-member"),
    });
    expect(await redeem("RECOVERY-2026")).toEqual({
      status: 409,
      body: problem("/problems/already-operator"),
    });

    mockDb.reset("multi-realm");
    expect(await redeem("REALM-2026")).toEqual({
      status: 409,
      body: problem("/problems/already-admitted"),
    });
  });

  it("refuses an unknown or used code, and the Unregistered", async () => {
    expect((await redeem("NOPE")).body).toEqual(problem("/problems/invalid-invitation"));
    expect((await redeem("JOIN-BEACH-2026")).status).toBe(201);
    expect((await redeem("JOIN-BEACH-2026")).body).toEqual(problem("/problems/invalid-invitation"));

    mockDb.reset("new-user");
    expect(await redeem("REALM-2026")).toEqual({
      status: 403,
      body: problem("/problems/registration-required"),
    });
  });
});

describe("POST /registrations", () => {
  it("registers with a Household code: the new User joins it, and its Realm", async () => {
    mockDb.reset("new-user");

    const { status, body } = await register("WELCOME-2026");
    expect(status).toBe(201);
    expect(body).toEqual({
      realm: { id: seededRealm.id, name: seededRealm.name, is_operator: false },
      household: invitingHousehold,
    });
    expect(await call("GET", "/me")).toMatchObject({ status: 200, body: { display_name: "Ana" } });
    expect((await call("GET", "/me")).body).not.toHaveProperty("is_instance_administrator");
  });

  it("registers with a Realm, recovery or bootstrap code", async () => {
    mockDb.reset("new-user");
    expect((await register("REALM-2026")).body).toEqual({
      realm: { id: neighbourRealm.id, name: neighbourRealm.name, is_operator: false },
    });

    mockDb.reset("new-user");
    expect((await register("RECOVERY-2026")).body).toEqual({
      realm: { id: seededRealm.id, name: seededRealm.name, is_operator: true },
    });
    expect(await call("GET", `/realms/${seededRealm.id}/households`)).toEqual({
      status: 200,
      body: { items: [] },
    });

    mockDb.reset("new-user");
    expect((await register("BOOTSTRAP-2026")).body).toEqual(
      problem("/problems/realm-name-required"),
    );
    expect((await call("GET", "/me")).status).toBe(403);
    expect((await register("BOOTSTRAP-2026", " ")).body).toEqual(
      problem("/problems/invalid-realm"),
    );
    expect((await call("GET", "/me")).status).toBe(403);
    expect((await register("BOOTSTRAP-2026", "The Silvas")).body).toEqual({
      realm: { id: bootstrapRealmId, name: "The Silvas", is_operator: true },
    });
  });

  it("refuses someone admitted to a Realm, and an unknown code", async () => {
    expect((await register("WELCOME-2026")).body).toEqual(problem("/problems/already-registered"));

    mockDb.reset("new-user");
    expect((await register("NOPE")).body).toEqual(problem("/problems/invalid-invitation"));
  });
});

describe("the Realm's Households", () => {
  it("lists and creates only the caller's Households in that Realm", async () => {
    mockDb.reset("multi-realm");

    const created = await call("POST", `/realms/${neighbourRealm.id}/households`, {
      name: "Boat",
      base_currency: "EUR",
    });
    expect(created.status).toBe(201);

    const names = async (realmId: string) =>
      (
        (await call("GET", `/realms/${realmId}/households`)).body as { items: { name: string }[] }
      ).items.map(({ name }) => name);
    expect(await names(seededRealm.id)).toEqual([seededHousehold.name, "Cabin"]);
    expect(await names(neighbourRealm.id)).toEqual(["Flat", "Boat"]);
  });
});

describe("a revoked Admission (`?mock-revoke-me`)", () => {
  it("takes the Realm away, and the rest stays", async () => {
    mockDb.reset("multi-realm");

    mockDb.write(withoutAdmission(mockDb.read(), neighbourRealm.id));

    expect((await realms()).items.map(({ id }) => id)).toEqual([seededRealm.id]);
    expect((await call("GET", `/realms/${neighbourRealm.id}`)).status).toBe(404);
    expect((await call("GET", `/realms/${neighbourRealm.id}/households`)).status).toBe(404);
    expect((await call("GET", `/realms/${seededRealm.id}/households`)).status).toBe(200);
  });

  it("leaves the User Unregistered when it was their last", async () => {
    mockDb.write(withoutAdmission(mockDb.read(), seededRealm.id));

    const registrationRequired = problem("/problems/registration-required");
    expect(await call("GET", "/realms")).toEqual({ status: 403, body: registrationRequired });
    expect(await call("GET", "/me")).toEqual({ status: 403, body: registrationRequired });
    expect(
      await call("GET", `/realms/${seededRealm.id}/households/${seededHousehold.household_id}`),
    ).toEqual({
      status: 403,
      body: registrationRequired,
    });
    // The Realm itself is 404 to the Unregistered, as in the backend.
    expect((await call("GET", `/realms/${seededRealm.id}`)).status).toBe(404);
  });
});

describe("PATCH /realms/{realm_id} (changeRealm)", () => {
  const rename = (realmId: string, name: unknown) => call("PATCH", `/realms/${realmId}`, { name });

  it("renames the Realm for an Operator, trimmed, and lists it so", async () => {
    expect(await rename(seededRealm.id, "  The Silvas ")).toEqual({
      status: 200,
      body: { id: seededRealm.id, name: "The Silvas", is_operator: true },
    });
    expect((await realms()).items).toEqual([
      { id: seededRealm.id, name: "The Silvas", is_operator: true },
    ]);
    expect((await call("GET", `/realms/${seededRealm.id}`)).body).toMatchObject({
      name: "The Silvas",
    });
  });

  it("refuses a name of only spaces with invalid-realm, and an empty or too long one with 400", async () => {
    expect(await rename(seededRealm.id, "   ")).toEqual({
      status: 422,
      body: problem("/problems/invalid-realm"),
    });
    expect((await rename(seededRealm.id, "")).status).toBe(400);
    expect((await rename(seededRealm.id, "x".repeat(201))).status).toBe(400);
    expect((await realms()).items[0]?.name).toBe(seededRealm.name);
  });

  it("answers operator-required to someone admitted who isn't an Operator, before checking the name", async () => {
    mockDb.reset("member-only");

    expect(await rename(seededRealm.id, "   ")).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
    expect((await realms()).items[0]?.name).toBe(seededRealm.name);
  });

  it("answers 404 for a Realm the caller isn't admitted to", async () => {
    expect((await rename(neighbourRealm.id, "Ours now")).status).toBe(404);
  });
});

describe("a demotion from another browser (`?mock-demote-me`)", () => {
  it("answers the next Operator-only call operator-required, and the User is no longer an Operator", async () => {
    mockDb.write(withDemotion(mockDb.read()));

    expect(await call("PATCH", `/realms/${seededRealm.id}`, { name: "The Silvas" })).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
    expect((await realms()).items).toEqual([
      { id: seededRealm.id, name: seededRealm.name, is_operator: false },
    ]);
  });

  it("waits for an Operator-only call: others go through", async () => {
    mockDb.write(withDemotion(mockDb.read()));

    expect((await realms()).items[0]?.is_operator).toBe(true);
    expect((await call("GET", `/realms/${seededRealm.id}/households`)).status).toBe(200);
    expect((await realms()).items[0]?.is_operator).toBe(true);
  });
});
