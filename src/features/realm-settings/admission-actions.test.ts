import { describe, expect, it } from "vitest";

import { admissionActions } from "./admission-actions";

const admission = (is_operator: boolean) => ({
  user_id: "0190f5f2-7c00-7000-8000-0000000000b0",
  admitted_at: "2026-05-02T16:00:00Z",
  is_operator,
});

describe("admissionActions", () => {
  it("offers a non-Operator Make Operator and Revoke Admission", () => {
    expect(admissionActions(admission(false), { isYou: false, operators: 1 })).toEqual({
      promote: { offered: true },
      demote: { offered: false },
      revoke: { offered: true, disabled: undefined },
    });
  });

  it("offers an Operator Remove as Operator, and turns Revoke Admission off until then", () => {
    expect(admissionActions(admission(true), { isYou: false, operators: 2 })).toEqual({
      promote: { offered: false },
      demote: { offered: true, disabled: undefined, confirmSelf: false },
      revoke: { offered: true, disabled: "operator" },
    });
  });

  it("offers you Remove as Operator for yourself, asking first", () => {
    expect(admissionActions(admission(true), { isYou: true, operators: 2 })).toMatchObject({
      demote: { offered: true, disabled: undefined, confirmSelf: true },
      revoke: { offered: true, disabled: "operator" },
    });
  });

  it("turns Remove as Operator off for the only Operator", () => {
    expect(admissionActions(admission(true), { isYou: true, operators: 1 })).toMatchObject({
      demote: { offered: true, disabled: "last-operator" },
    });
  });
});
