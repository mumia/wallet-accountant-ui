import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";

import type { components } from "../api/schema.gen";
import { defaultNS, resources } from "../app/i18n";
import { extensibleEnum } from "../test/contract";
import { memberNotificationText, realmNotificationKinds } from "./notification-text";

type Notification = components["schemas"]["Notification"];

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: "en", defaultNS, resources, interpolation: { escapeValue: false } });
});

const me = "0190f5f2-7c00-7000-8000-0000000000aa";
const ana = { user_id: "0190f5f2-7c00-7000-8000-0000000000c1", display_name: "Ana" };
const rui = { user_id: "0190f5f2-7c00-7000-8000-0000000000c2", display_name: "Rui" };
const unnamed = { user_id: "0190f5f2-7c00-7000-8000-0000000000c3" };
const you = { user_id: me, display_name: "Sam" };

const textFor = (myUserId: string | undefined, fields: Partial<Notification>) =>
  memberNotificationText(
    {
      notification_id: "0190f5f2-7c00-7000-8000-000000000611",
      kind: "MEMBER_JOINED",
      created_at: "2026-11-24T10:00:00Z",
      read: false,
      ...fields,
    },
    myUserId,
    i18n.getFixedT("en", ["shell", "realms"]),
  );
const text = (fields: Partial<Notification>) => textFor(me, fields);

describe("a member Notification", () => {
  it("says who joined, who left, and who removed whom", () => {
    expect(text({ kind: "MEMBER_JOINED", member: ana })).toBe("Ana joined the Household");
    expect(text({ kind: "MEMBER_LEFT", member: ana })).toBe("Ana left the Household");
    expect(text({ kind: "MEMBER_REMOVED", member: ana, removed_by: rui })).toBe("Rui removed Ana");
  });

  it('reads "You" for the caller, as the member and as the remover', () => {
    expect(text({ kind: "MEMBER_JOINED", member: you })).toBe("You joined the Household");
    expect(text({ kind: "MEMBER_LEFT", member: you })).toBe("You left the Household");
    expect(text({ kind: "MEMBER_REMOVED", member: you, removed_by: rui })).toBe("Rui removed you");
    expect(text({ kind: "MEMBER_REMOVED", member: ana, removed_by: you })).toBe("You removed Ana");
  });

  it("uses the caller's name while GET /me hasn't answered", () => {
    expect(textFor(undefined, { kind: "MEMBER_JOINED", member: you })).toBe(
      "Sam joined the Household",
    );
  });

  it('reads "A member" for a User without a display name', () => {
    expect(text({ kind: "MEMBER_JOINED", member: unnamed })).toBe("A member joined the Household");
    expect(text({ kind: "MEMBER_LEFT", member: unnamed })).toBe("A member left the Household");
    expect(text({ kind: "MEMBER_REMOVED", member: unnamed, removed_by: rui })).toBe(
      "Rui removed a member",
    );
    expect(text({ kind: "MEMBER_REMOVED", member: ana, removed_by: unnamed })).toBe(
      "A member removed Ana",
    );
    expect(text({ kind: "MEMBER_REMOVED", member: ana })).toBe("A member removed Ana");
  });

  it("is shown as sent without a member, like a kind this build doesn't know", () => {
    expect(text({ kind: "MEMBER_JOINED" })).toBeUndefined();
    expect(text({ kind: "MEMBER_LEFT" })).toBeUndefined();
    expect(text({ kind: "MEMBER_REMOVED", removed_by: rui })).toBeUndefined();
    expect(text({ kind: "OPERATOR_PROMOTED", promoted_by: rui })).toBeUndefined();
    expect(text({ kind: "SUSPECTED_DUPLICATES_FOUND", member: ana })).toBeUndefined();
    expect(text({ kind: "MEMBER_PROMOTED", member: ana })).toBeUndefined();
  });
});

describe("a Realm Notification", () => {
  it("knows the contract's Realm kinds", () => {
    expect(extensibleEnum("Notification")).toEqual(
      expect.arrayContaining([...realmNotificationKinds]),
    );
    expect([...realmNotificationKinds].sort()).toEqual([
      "ADMISSION_REVOKED",
      "OPERATOR_DEMOTED",
      "OPERATOR_PROMOTED",
    ]);
  });

  it("says who made whom an Operator, or that a recovery code did", () => {
    expect(text({ kind: "OPERATOR_PROMOTED", member: ana, promoted_by: rui })).toBe(
      "Rui made Ana an Operator",
    );
    expect(text({ kind: "OPERATOR_PROMOTED", member: ana })).toBe(
      "Ana became an Operator with a recovery code",
    );
  });

  it("says who removed whom as an Operator, and who stepped down", () => {
    expect(text({ kind: "OPERATOR_DEMOTED", member: ana, demoted_by: rui })).toBe(
      "Rui removed Ana as an Operator",
    );
    expect(text({ kind: "OPERATOR_DEMOTED", member: ana, demoted_by: ana })).toBe(
      "Ana stepped down as an Operator",
    );
  });

  it("says who revoked whose Admission", () => {
    expect(text({ kind: "ADMISSION_REVOKED", member: ana, revoked_by: rui })).toBe(
      "Rui revoked Ana's Admission to the Realm",
    );
  });

  it('reads "You" for the caller, on either side', () => {
    expect(text({ kind: "OPERATOR_PROMOTED", member: you, promoted_by: rui })).toBe(
      "Rui made you an Operator",
    );
    expect(text({ kind: "OPERATOR_PROMOTED", member: ana, promoted_by: you })).toBe(
      "You made Ana an Operator",
    );
    expect(text({ kind: "OPERATOR_PROMOTED", member: you })).toBe(
      "You became an Operator with a recovery code",
    );
    expect(text({ kind: "OPERATOR_DEMOTED", member: you, demoted_by: rui })).toBe(
      "Rui removed you as an Operator",
    );
    expect(text({ kind: "OPERATOR_DEMOTED", member: ana, demoted_by: you })).toBe(
      "You removed Ana as an Operator",
    );
    expect(text({ kind: "OPERATOR_DEMOTED", member: you, demoted_by: you })).toBe(
      "You stepped down as an Operator",
    );
    expect(text({ kind: "ADMISSION_REVOKED", member: you, revoked_by: rui })).toBe(
      "Rui revoked your Admission to the Realm",
    );
    expect(text({ kind: "ADMISSION_REVOKED", member: ana, revoked_by: you })).toBe(
      "You revoked Ana's Admission to the Realm",
    );
  });

  it('reads "A User" for one without a display name, or a missing actor', () => {
    expect(text({ kind: "OPERATOR_PROMOTED", member: unnamed, promoted_by: rui })).toBe(
      "Rui made a User an Operator",
    );
    expect(text({ kind: "OPERATOR_PROMOTED", member: unnamed })).toBe(
      "A User became an Operator with a recovery code",
    );
    expect(text({ kind: "OPERATOR_DEMOTED", member: ana, demoted_by: unnamed })).toBe(
      "A User removed Ana as an Operator",
    );
    expect(text({ kind: "OPERATOR_DEMOTED", member: ana })).toBe(
      "A User removed Ana as an Operator",
    );
    expect(text({ kind: "ADMISSION_REVOKED", member: unnamed, revoked_by: rui })).toBe(
      "Rui revoked a User's Admission to the Realm",
    );
    expect(text({ kind: "ADMISSION_REVOKED", member: ana })).toBe(
      "A User revoked Ana's Admission to the Realm",
    );
  });
});
