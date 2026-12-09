// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";
import { mockUserId, seededHousehold, seededRealm, withDemotion, withoutAdmission } from "./db";

const api = "http://localhost/api";
const examples = seededRealm.id;

type IssuedInvitation = components["schemas"]["IssuedInvitation"];
type InvitationList = components["schemas"]["InvitationList"];
type Redemption = components["schemas"]["Redemption"];

async function call(method: string, path: string, options: { body?: unknown; key?: string } = {}) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": options.key ?? crypto.randomUUID(),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? undefined : JSON.parse(text)) as unknown };
}

async function issue(options: { key?: string; realmId?: string } = {}) {
  const { status, body } = await call(
    "POST",
    `/realms/${options.realmId ?? examples}/invitations`,
    options.key === undefined ? {} : { key: options.key },
  );
  return { status, body: body as IssuedInvitation };
}

async function list(realmId = examples) {
  const { status, body } = await call("GET", `/realms/${realmId}/invitations`);
  return { status, body: body as InvitationList };
}

const revoke = (invitationId: string, realmId = examples) =>
  call("DELETE", `/realms/${realmId}/invitations/${invitationId}`);

const problem = (type: string) => expect.objectContaining({ type }) as unknown;

describe("the mock's Realm Invitations", () => {
  it("issues one with a random code that expires 24 hours later, listed without its code", async () => {
    const before = Date.now();
    const { status, body } = await issue();

    expect(status).toBe(201);
    expect(body.code).toMatch(/^[\w-]{40,}$/);
    const expires = new Date(body.expires_at).getTime();
    expect(expires - before).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000);
    expect(expires - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);

    const listed = await list();
    expect(listed).toEqual({
      status: 200,
      body: {
        items: [
          {
            invitation_id: body.invitation_id,
            issued_by: { user_id: mockUserId, display_name: "Sam" },
            issued_at: expect.any(String) as string,
            expires_at: body.expires_at,
          },
        ],
      },
    });
    expect(JSON.stringify(listed.body)).not.toContain(body.code);
  });

  it("gives a replay with the same Idempotency-Key the same code, and another key a new one", async () => {
    const first = await issue({ key: "key-1" });
    const replay = await issue({ key: "key-1" });
    const other = await issue({ key: "key-2" });

    expect(replay.body).toEqual(first.body);
    expect(other.body.code).not.toBe(first.body.code);
    expect((await list()).body.items).toHaveLength(2);
  });

  it("lists only Invitations to the Realm, not to its Households", async () => {
    await call(
      "POST",
      `/realms/${examples}/households/${seededHousehold.household_id}/invitations`,
    );

    expect((await list()).body.items).toEqual([]);
  });

  it("revokes an open one, which leaves the list; revoking it again is 404", async () => {
    const { body } = await issue();

    expect(await revoke(body.invitation_id)).toEqual({ status: 204, body: undefined });
    expect((await list()).body.items).toEqual([]);
    expect((await revoke(body.invitation_id)).status).toBe(404);
    expect((await revoke(crypto.randomUUID())).status).toBe(404);
  });

  it("answers 403 operator-required to someone admitted who isn't an Operator", async () => {
    const { body } = await issue();
    mockDb.reset("member-only");

    for (const answer of [await issue(), await list(), await revoke(body.invitation_id)]) {
      expect(answer).toEqual({ status: 403, body: problem("/problems/operator-required") });
    }
  });

  it("answers 403 operator-required once an Operator demotes the User (mock-demote-me)", async () => {
    mockDb.write(withDemotion(mockDb.read()));

    expect(await list()).toEqual({ status: 403, body: problem("/problems/operator-required") });
    expect((await issue()).status).toBe(403);
  });

  it("answers 404 for a Realm the User isn't admitted to", async () => {
    const elsewhere = crypto.randomUUID();

    expect((await issue({ realmId: elsewhere })).status).toBe(404);
    expect((await list(elsewhere)).status).toBe(404);
    expect((await revoke(crypto.randomUUID(), elsewhere)).status).toBe(404);
  });
});

describe("redeeming a Realm Invitation", () => {
  const redeem = (invitation_code: string) =>
    call("POST", "/redemptions", { body: { invitation_code } });

  it("refuses someone already admitted, and the code stays unused", async () => {
    const { body } = await issue();

    expect(await redeem(body.code)).toEqual({
      status: 409,
      body: problem("/problems/already-admitted"),
    });
    expect((await list()).body.items).toHaveLength(1);
  });

  it("admits to the Realm and no Household, once", async () => {
    mockDb.reset("multi-realm");
    const { body } = await issue();
    mockDb.write(withoutAdmission(mockDb.read(), examples));

    const redeemed = await redeem(body.code);

    expect(redeemed.status).toBe(201);
    const redemption = redeemed.body as Redemption;
    expect(redemption).toEqual({
      realm: { id: examples, name: seededRealm.name, is_operator: false },
    });
    const households = await call("GET", `/realms/${examples}/households`);
    expect(households.body).toEqual({ items: [] });
    expect(await redeem(body.code)).toEqual({
      status: 422,
      body: problem("/problems/invalid-invitation"),
    });
  });
});
