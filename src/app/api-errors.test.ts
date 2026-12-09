import { describe, expect, it, vi } from "vitest";

import type { Problem } from "../api/problem";
import { handleApiError, type ApiErrorActions } from "./api-errors";
import { createQueryClient } from "./query-client";

const registrationRequired: Problem = {
  type: "/problems/registration-required",
  title: "Registration required",
  status: 403,
};

const operatorRequired: Problem = {
  type: "/problems/operator-required",
  title: "Operator required",
  status: 403,
};

function actionsAt(pathname: string) {
  const toRegister = vi.fn<() => void>();
  const refreshRealms = vi.fn<() => void>();
  const leaveRealmSettings = vi.fn<(realmId: string) => void>();
  const actions: ApiErrorActions = {
    pathname: () => pathname,
    toRegister,
    refreshRealms,
    leaveRealmSettings,
  };
  return { actions, toRegister, refreshRealms, leaveRealmSettings };
}

const realmId = "0190f5f2-7c00-7000-8000-000000000a01";
const realm = `/realms/${realmId}`;
const inAHousehold = `${realm}/households/0190f5f2-7c00-7000-8000-000000000001`;

describe("handleApiError", () => {
  it.each([inAHousehold, `${inAHousehold}/budgets`, realm])(
    "sends an Unregistered User at %s to /register",
    (pathname) => {
      const { actions, toRegister } = actionsAt(pathname);

      handleApiError(registrationRequired, actions);

      expect(toRegister).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ["another 403", { ...registrationRequired, type: "/problems/forbidden" }],
    ["a 404", { type: "about:blank", title: "Not Found", status: 404 }],
    ["registration-required with another status", { ...registrationRequired, status: 409 }],
    ["a network error", new TypeError("Failed to fetch")],
    ["anything else", new Error("boom")],
  ])("leaves %s to the screen", (_name, error) => {
    const { actions, toRegister } = actionsAt(inAHousehold);

    handleApiError(error, actions);

    expect(toRegister).not.toHaveBeenCalled();
  });

  it.each(["/", "/register", "/join"])(
    "leaves %s, which handles registration-required itself, where it is",
    (pathname) => {
      const { actions, toRegister } = actionsAt(pathname);

      handleApiError(registrationRequired, actions);

      expect(toRegister).not.toHaveBeenCalled();
    },
  );
});

describe("handleApiError and the Operator role", () => {
  it.each([`${realm}/settings/general`, `${realm}/settings/admissions`, `${realm}/settings`])(
    "takes a demoted Operator at %s out of Realm settings, to the Realm, with the Realms read again",
    (pathname) => {
      const { actions, refreshRealms, leaveRealmSettings, toRegister } = actionsAt(pathname);

      handleApiError(operatorRequired, actions);

      expect(refreshRealms).toHaveBeenCalledOnce();
      expect(leaveRealmSettings).toHaveBeenCalledExactlyOnceWith(realmId);
      expect(toRegister).not.toHaveBeenCalled();
    },
  );

  it.each([inAHousehold, realm, "/"])(
    "outside Realm settings (%s), only reads the Realms again",
    (pathname) => {
      const { actions, refreshRealms, leaveRealmSettings } = actionsAt(pathname);

      handleApiError(operatorRequired, actions);

      expect(refreshRealms).toHaveBeenCalledOnce();
      expect(leaveRealmSettings).not.toHaveBeenCalled();
    },
  );

  it("leaves any other failure in Realm settings to the screen", () => {
    const { actions, refreshRealms, leaveRealmSettings } = actionsAt(`${realm}/settings/general`);

    handleApiError(
      { type: "/problems/invalid-realm", title: "Invalid Realm", status: 422 },
      actions,
    );
    handleApiError({ ...operatorRequired, status: 409 }, actions);

    expect(refreshRealms).not.toHaveBeenCalled();
    expect(leaveRealmSettings).not.toHaveBeenCalled();
  });
});

describe("the query client", () => {
  it("hands every failed read and write to the API error handler", async () => {
    const onApiError = vi.fn<(error: unknown) => void>();
    const queryClient = createQueryClient({ onApiError });
    const readFailure = new Error("read failed");
    const writeFailure = new Error("write failed");

    await expect(
      queryClient.query({
        queryKey: ["get", "/realms"],
        queryFn: () => Promise.reject(readFailure),
      }),
    ).rejects.toBe(readFailure);
    await expect(
      queryClient
        .getMutationCache()
        .build(queryClient, { mutationFn: () => Promise.reject(writeFailure) })
        .execute(undefined),
    ).rejects.toBe(writeFailure);

    expect(onApiError.mock.calls).toEqual([[readFailure], [writeFailure]]);
  });
});
