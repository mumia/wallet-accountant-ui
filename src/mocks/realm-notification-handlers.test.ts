// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { mockDb } from "../test/server";
import { mockUserId, neighbourRealm, seededRealm, withDemotion, withoutAdmission } from "./db";

const api = "http://localhost/api";

type NotificationList = components["schemas"]["NotificationList"];
type Notification = components["schemas"]["Notification"];

async function call(method: string, path: string) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: { "Idempotency-Key": crypto.randomUUID() },
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? undefined : JSON.parse(text)) as unknown };
}

const problem = (type: string) => expect.objectContaining({ type }) as unknown;
const list = (realmId: string = seededRealm.id) => call("GET", `/realms/${realmId}/notifications`);
const markRead = (notificationId: string, realmId: string = seededRealm.id) =>
  call("POST", `/realms/${realmId}/notifications/${notificationId}/read`);
const items = async () => ((await list()).body as NotificationList).items;

describe("GET /realms/{realm_id}/notifications", () => {
  it("lists the Realm's Notifications newest first, with the caller's read state", async () => {
    const answer = await list();

    expect(answer.status).toBe(200);
    const listed = (answer.body as NotificationList).items;
    expect(listed.map(({ kind }) => kind)).toEqual([
      "OPERATOR_PROMOTED",
      "OPERATOR_DEMOTED",
      "OPERATOR_PROMOTED",
      "ADMISSION_REVOKED",
    ]);
    // The newest: the caller recovered the Realm with a recovery code, unread.
    expect(listed[0]).toMatchObject({ member: { user_id: mockUserId }, read: false });
    expect(listed[0]).not.toHaveProperty("promoted_by");
    expect(listed.slice(1).every(({ read }) => read)).toBe(true);
    const created = listed.map(({ created_at }) => created_at);
    expect(created).toEqual([...created].sort().reverse());
  });

  it("answers 403 operator-required to someone admitted who isn't an Operator", async () => {
    mockDb.reset("member-only");

    expect(await list()).toEqual({ status: 403, body: problem("/problems/operator-required") });
  });

  it("answers 403 operator-required once `?mock-demote-me` demotes the caller", async () => {
    mockDb.write(withDemotion(mockDb.read()));

    expect(await list()).toEqual({ status: 403, body: problem("/problems/operator-required") });
  });

  it("answers 404 for a Realm the caller isn't admitted to", async () => {
    expect(await list(neighbourRealm.id)).toEqual({ status: 404, body: problem("about:blank") });
  });

  it("answers 403 registration-required to the Unregistered", async () => {
    mockDb.write(withoutAdmission(mockDb.read(), seededRealm.id));

    expect(await list()).toEqual({
      status: 403,
      body: problem("/problems/registration-required"),
    });
  });
});

describe("POST /realms/{realm_id}/notifications/{notification_id}/read", () => {
  it("marks it read for the caller, and again changes nothing", async () => {
    const [newest] = await items();
    if (newest === undefined) {
      throw new Error("no Realm Notification seeded");
    }

    const answer = await markRead(newest.notification_id);

    expect(answer).toEqual({ status: 200, body: { ...newest, read: true } });
    expect((await items())[0]?.read).toBe(true);
    expect((await markRead(newest.notification_id)).body).toEqual<Notification>({
      ...newest,
      read: true,
    });
    expect((await items()).every(({ read }) => read)).toBe(true);
  });

  it("answers 404 for a Notification the Realm doesn't have", async () => {
    expect(await markRead("0190f5f2-7c00-7000-8000-00000000ffff")).toEqual({
      status: 404,
      body: problem("about:blank"),
    });
  });

  it("answers 403 operator-required to someone admitted who isn't an Operator", async () => {
    const [newest] = await items();
    mockDb.reset("member-only");

    expect(await markRead(newest?.notification_id ?? "")).toEqual({
      status: 403,
      body: problem("/problems/operator-required"),
    });
  });

  it("answers 404 for a Realm the caller isn't admitted to", async () => {
    const [newest] = await items();

    expect(await markRead(newest?.notification_id ?? "", neighbourRealm.id)).toEqual({
      status: 404,
      body: problem("about:blank"),
    });
  });
});
