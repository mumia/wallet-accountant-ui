import { ErrorResponse } from "oidc-client-ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createRenewalRetry,
  createSessionEndedSignal,
  renewalRefused,
  returnPath,
  userManagerSettings,
} from "./session";

describe("returnPath", () => {
  it.each([
    [
      { returnTo: "/households/1/accounts/2/to-review?booking_month=2026-01" },
      "/households/1/accounts/2/to-review?booking_month=2026-01",
    ],
    [{ returnTo: "/" }, "/"],
    // An Invitation link survives the sign-in round trip.
    [
      { returnTo: "/register?invitation_code=WELCOME-2026" },
      "/register?invitation_code=WELCOME-2026",
    ],
  ])("comes back to %j", (state, path) => {
    expect(returnPath(state)).toBe(path);
  });

  it.each([
    ["no state", undefined],
    ["another origin", { returnTo: "https://evil.example/" }],
    ["a protocol-relative URL", { returnTo: "//evil.example/" }],
    ["a non-string", { returnTo: 42 }],
  ])("goes home for %s", (_name, state) => {
    expect(returnPath(state)).toBe("/");
  });
});

describe("userManagerSettings", () => {
  it("signs in through the web app with PKCE and a refresh token", () => {
    const settings = userManagerSettings(
      {
        apiBaseUrl: "/api",
        oidc: {
          issuer: "https://auth.localhost:18443",
          clientId: "web-client",
          audience: "wallet-accountant",
          redirectPath: "/auth/callback",
          postLogoutRedirectPath: "/",
        },
      },
      "https://localhost:5173",
    );

    expect(settings).toMatchObject({
      authority: "https://auth.localhost:18443",
      client_id: "web-client",
      redirect_uri: "https://localhost:5173/auth/callback",
      post_logout_redirect_uri: "https://localhost:5173/",
      response_type: "code",
      automaticSilentRenew: true,
    });
    expect(settings.scope?.split(" ")).toContain("offline_access");
    // Never localStorage, which may be blocked: the app would not start.
    expect(settings.userStore).toBeDefined();
    expect(settings.stateStore).toBeDefined();
  });

  it("reads the profile from userinfo, since Zitadel's ID token carries only the subject", () => {
    const settings = userManagerSettings(
      {
        apiBaseUrl: "/api",
        oidc: {
          issuer: "https://auth.localhost:18443",
          clientId: "web-client",
          audience: "wallet-accountant",
          redirectPath: "/auth/callback",
          postLogoutRedirectPath: "/",
        },
      },
      "https://localhost:5173",
    );

    expect(settings.loadUserInfo).toBe(true);
  });
});

describe("the session-ended signal", () => {
  it("tells its listeners once", () => {
    const signal = createSessionEndedSignal();
    const listener = vi.fn();
    signal.subscribe(listener);

    signal.end();
    signal.end();

    expect(signal.ended()).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
  });
});

describe("renewalRefused", () => {
  it("is true when Zitadel refused the refresh token", () => {
    expect(renewalRefused(new ErrorResponse({ error: "invalid_grant" }))).toBe(true);
  });

  it.each([
    ["offline", new TypeError("Failed to fetch")],
    ["anything else", new Error("timeout")],
  ])("is false when %s", (_name, error) => {
    expect(renewalRefused(error)).toBe(false);
  });
});

describe("the renewal retry", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renews again when the browser is back online, then stops", async () => {
    const renew = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({});
    const refused = vi.fn();
    createRenewalRetry(renew, refused, 1000).start();

    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);

    expect(renew).toHaveBeenCalledTimes(2);
    expect(refused).not.toHaveBeenCalled();
  });

  it("keeps trying on a timer while Zitadel can't be reached", async () => {
    const renew = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    const retry = createRenewalRetry(renew, vi.fn(), 1000);
    retry.start();
    retry.start();

    await vi.advanceTimersByTimeAsync(3000);

    expect(renew).toHaveBeenCalledTimes(3);
  });

  it("ends the session when the renewal is refused", async () => {
    const renew = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValue(new ErrorResponse({ error: "invalid_grant" }));
    const refused = vi.fn();
    createRenewalRetry(renew, refused, 1000).start();

    await vi.advanceTimersByTimeAsync(5000);

    expect(renew).toHaveBeenCalledOnce();
    expect(refused).toHaveBeenCalledOnce();
  });
});
