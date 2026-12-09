// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";
import {
  householdMembers,
  invitingHousehold,
  mockUserId,
  neighbourRealm,
  seededHousehold,
  seededRealm,
  seededRealmNotifications,
} from "./db";

const api = "http://localhost/api";

type AdmissionList = components["schemas"]["AdmissionList"];
type MemberList = components["schemas"]["MemberList"];

async function call(method: string, path: string) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? undefined : JSON.parse(text)) as unknown };
}

const problem = (type: string) => expect.objectContaining({ type }) as unknown;

const rui = "0190f5f2-7c00-7000-8000-0000000000b0";
const ana = "0190f5f2-7c00-7000-8000-0000000000c1";

const admissions = async (realmId = seededRealm.id) =>
  (await call("GET", `/realms/${realmId}/admissions`)).body as AdmissionList;

describe("GET /realms/{id}/admissions", () => {
  it("lists everyone admitted, oldest first, the mock User included", async () => {
    expect(await admissions()).toEqual({
      items: [
        {
          user_id: mockUserId,
          display_name: "Sam",
          admitted_at: "2026-01-01T08:00:00Z",
          is_operator: true,
        },
        {
          user_id: rui,
          display_name: "Rui",
          admitted_at: "2026-05-02T16:00:00Z",
          is_operator: false,
        },
        {
          user_id: ana,
          display_name: "Ana",
          admitted_at: "2026-05-20T10:00:00Z",
          is_operator: false,
        },
      ],
    });
  });

  it("answers operator-required to someone admitted who isn't an Operator", async () => {
    mockDb.reset("multi-realm");
    expect(await call("GET", `/realms/${neighbourRealm.id}/admissions`)).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
  });
});

const seededIds = new Set(seededRealmNotifications().map(({ notification_id }) => notification_id));
/** The Realm Notifications raised by the test, newest first, without ticket 09's seeds. */
const realmNotifications = (realmId = seededRealm.id) =>
  (mockDb.read().realms.find(({ id }) => id === realmId)?.realmNotifications ?? []).filter(
    ({ notification_id }) => !seededIds.has(notification_id),
  );
const operatorIds = async () =>
  (await admissions()).items.filter(({ is_operator }) => is_operator).map(({ user_id }) => user_id);

const sam = { user_id: mockUserId, display_name: "Sam" };
const operators = (userId: string) => `/realms/${seededRealm.id}/operators/${userId}`;

describe("PUT /realms/{id}/operators/{user_id}", () => {
  it("makes an admitted User an Operator, and raises OPERATOR_PROMOTED for every Operator", async () => {
    expect(await call("PUT", operators(rui))).toEqual({ status: 204, body: undefined });

    expect(await operatorIds()).toEqual([mockUserId, rui]);
    expect(realmNotifications()).toEqual([
      expect.objectContaining({
        kind: "OPERATOR_PROMOTED",
        member: { user_id: rui, display_name: "Rui" },
        promoted_by: sam,
        read: false,
      }),
    ]);
  });

  it("records nothing for promoting an Operator again", async () => {
    await call("PUT", operators(rui));
    expect((await call("PUT", operators(rui))).status).toBe(204);
    expect(realmNotifications()).toHaveLength(1);
  });

  it("answers 404 for a User who isn't admitted, but operator-required to a non-Operator first", async () => {
    expect((await call("PUT", operators(crypto.randomUUID()))).status).toBe(404);

    mockDb.reset("member-only");
    expect(await call("PUT", operators(crypto.randomUUID()))).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
    expect(realmNotifications()).toEqual([]);
  });
});

describe("DELETE /realms/{id}/admissions/{user_id}", () => {
  const admission = (userId: string) => `/realms/${seededRealm.id}/admissions/${userId}`;

  it("revokes a User's Admission, and raises ADMISSION_REVOKED for every Operator", async () => {
    expect(await call("DELETE", admission(ana))).toEqual({ status: 204, body: undefined });

    expect((await admissions()).items.map(({ user_id }) => user_id)).toEqual([mockUserId, rui]);
    expect(realmNotifications()).toEqual([
      expect.objectContaining({
        kind: "ADMISSION_REVOKED",
        member: { user_id: ana, display_name: "Ana" },
        revoked_by: sam,
        read: false,
      }),
    ]);
  });

  it("removes them from every Household of theirs in the Realm, each raising MEMBER_REMOVED", async () => {
    const home = seededHousehold.household_id;
    const state = mockDb.read();
    mockDb.write({
      ...state,
      members: {
        ...state.members,
        [home]: [
          ...householdMembers(state, home),
          { user_id: ana, joined_at: "2026-05-21T10:00:00Z" },
        ],
      },
    });

    expect((await call("DELETE", admission(ana))).status).toBe(204);

    const members = await call("GET", `/realms/${seededRealm.id}/households/${home}/members`);
    expect((members.body as MemberList).items.map(({ user_id }) => user_id)).toEqual([mockUserId]);
    expect(mockDb.read().notifications?.[home]?.[0]).toEqual(
      expect.objectContaining({
        kind: "MEMBER_REMOVED",
        member: { user_id: ana, display_name: "Ana" },
        removed_by: sam,
      }),
    );
  });

  it("answers operator-admission for an Operator, who must be demoted first", async () => {
    await call("PUT", operators(ana));

    expect(await call("DELETE", admission(ana))).toEqual({
      status: 409,
      body: problem("/problems/operator-admission"),
    });
    expect(await operatorIds()).toEqual([mockUserId, ana]);
  });

  it("answers last-member, naming the Household, for its last member, revoking nothing", async () => {
    expect(await call("DELETE", admission(rui))).toEqual({
      status: 409,
      body: expect.objectContaining({
        type: "/problems/last-member",
        detail: expect.stringContaining(
          `"Beach house" (${invitingHousehold.household_id})`,
        ) as unknown,
      }) as unknown,
    });
    expect((await admissions()).items.map(({ user_id }) => user_id)).toContain(rui);
    expect(realmNotifications()).toEqual([]);
  });

  it("answers 404 for a User who isn't admitted, but operator-required to a non-Operator first", async () => {
    expect((await call("DELETE", admission(crypto.randomUUID()))).status).toBe(404);

    mockDb.reset("member-only");
    expect(await call("DELETE", admission(ana))).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
  });
});

describe("DELETE /realms/{id}/operators/{user_id}", () => {
  it("demotes another Operator, who stays admitted, and raises OPERATOR_DEMOTED", async () => {
    await call("PUT", operators(rui));

    expect(await call("DELETE", operators(rui))).toEqual({ status: 204, body: undefined });

    expect(await operatorIds()).toEqual([mockUserId]);
    expect((await admissions()).items.map(({ user_id }) => user_id)).toContain(rui);
    expect(realmNotifications()[0]).toEqual(
      expect.objectContaining({
        kind: "OPERATOR_DEMOTED",
        member: { user_id: rui, display_name: "Rui" },
        demoted_by: sam,
        read: false,
      }),
    );
  });

  it("demotes the caller themselves, who is then refused Operator-only calls", async () => {
    await call("PUT", operators(rui));

    expect((await call("DELETE", operators(mockUserId))).status).toBe(204);

    expect(realmNotifications()[0]).toEqual(
      expect.objectContaining({ kind: "OPERATOR_DEMOTED", member: sam, demoted_by: sam }),
    );
    expect((await call("GET", `/realms/${seededRealm.id}/admissions`)).status).toBe(403);
  });

  it("answers last-operator to demoting the last Operator, changing nothing", async () => {
    expect(await call("DELETE", operators(mockUserId))).toEqual({
      status: 409,
      body: problem("/problems/last-operator"),
    });
    expect(await operatorIds()).toEqual([mockUserId]);
    expect(realmNotifications()).toEqual([]);
  });

  it("answers 404 for a User who isn't an Operator, but operator-required to a non-Operator first", async () => {
    expect((await call("DELETE", operators(rui))).status).toBe(404);

    mockDb.reset("member-only");
    expect(await call("DELETE", operators(rui))).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
  });
});
