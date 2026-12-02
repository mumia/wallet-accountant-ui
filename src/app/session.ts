// The sign-in session (spec, "Stack" and "Talking to the API"): oidc-client-ts
// against Zitadel's `web` app, authorization code with PKCE, refresh tokens in
// sessionStorage, renewed in the background. No backend-for-frontend.
import {
  ErrorTimeout,
  UserManager,
  WebStorageStateStore,
  type User,
  type UserManagerSettings,
} from "oidc-client-ts";

import type { ApiAuth } from "../api/auth";
import type { Config } from "./config";

export function userManagerSettings(config: Config, origin: string): UserManagerSettings {
  return {
    authority: config.oidc.issuer,
    client_id: config.oidc.clientId,
    redirect_uri: origin + config.oidc.redirectPath,
    post_logout_redirect_uri: origin + config.oidc.postLogoutRedirectPath,
    response_type: "code",
    // offline_access asks for a refresh token; email is shown on /register.
    scope: "openid profile email offline_access",
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    // The PKCE verifier and state of a sign-in in flight. oidc-client-ts would
    // use localStorage, which may be blocked; the redirect comes back to this tab.
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
    automaticSilentRenew: true,
    // Zitadel's ID token carries only the subject unless the app asserts
    // userinfo in it; the email /register shows comes from userinfo.
    loadUserInfo: true,
  };
}

/** What a sign-in redirect carries through Zitadel and back. */
export interface SignInState {
  returnTo: string;
}

/** The page to come back to: the current path, query and hash. */
export function currentPage(): SignInState {
  const { pathname, search, hash } = window.location;
  return { returnTo: pathname + search + hash };
}

/**
 * Where to go after signing in: the page the User was on, but only a path on
 * this origin, so the state can never send anyone elsewhere.
 */
export function returnPath(state: unknown): string {
  if (typeof state !== "object" || state === null) {
    return "/";
  }
  const { returnTo } = state as Record<string, unknown>;
  if (typeof returnTo !== "string" || !returnTo.startsWith("/") || returnTo.startsWith("//")) {
    return "/";
  }
  return returnTo;
}

/** A tiny store the session-ended dialog subscribes to. */
export interface SessionEndedSignal {
  subscribe: (listener: () => void) => () => void;
  ended: () => boolean;
  end: () => void;
}

export function createSessionEndedSignal(): SessionEndedSignal {
  const listeners = new Set<() => void>();
  let isEnded = false;
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    ended: () => isEnded,
    end() {
      if (!isEnded) {
        isEnded = true;
        listeners.forEach((listener) => {
          listener();
        });
      }
    },
  };
}

/**
 * Whether a failed renewal never got an answer from Zitadel: offline, the
 * computer asleep, a timeout (fetch rejects with a TypeError). Renewing is then
 * worth trying again. Any other failure, such as Zitadel refusing the refresh
 * token, means the session is over.
 */
export function renewalUnreachable(error: unknown): boolean {
  return error instanceof TypeError || error instanceof ErrorTimeout;
}

/**
 * After a background renewal couldn't reach Zitadel: tries again as soon as the
 * browser is back online or the tab is shown again, and every `everyMs`, until
 * a renewal succeeds or fails for another reason (then `ended`). A tab left
 * alone while the computer sleeps thus carries on instead of showing an error.
 */
export function createRenewalRetry(
  renew: () => Promise<unknown>,
  ended: () => void,
  everyMs = 30_000,
): { start: () => void } {
  let stop: (() => void) | undefined;
  let attempting = false;

  const attempt = async () => {
    if (attempting) {
      return;
    }
    attempting = true;
    try {
      await renew();
      stop?.();
    } catch (error) {
      if (!renewalUnreachable(error)) {
        stop?.();
        ended();
      }
    } finally {
      attempting = false;
    }
  };
  const onOnline = () => void attempt();
  const onVisible = () => {
    if (document.visibilityState === "visible") {
      void attempt();
    }
  };

  return {
    start() {
      if (stop !== undefined) {
        return;
      }
      const timer = setInterval(onOnline, everyMs);
      window.addEventListener("online", onOnline);
      document.addEventListener("visibilitychange", onVisible);
      stop = () => {
        clearInterval(timer);
        window.removeEventListener("online", onOnline);
        document.removeEventListener("visibilitychange", onVisible);
        stop = undefined;
      };
    },
  };
}

export interface Session {
  userManager: UserManager;
  sessionEnded: SessionEndedSignal;
  apiAuth: ApiAuth;
}

export function createSession(config: Config): Session {
  const userManager = new UserManager(userManagerSettings(config, window.location.origin));
  const sessionEnded = createSessionEndedSignal();
  /** One renewal at a time: refresh tokens rotate, so a second use would be refused. */
  let renewing: Promise<User | null> | undefined;
  const renew = () =>
    (renewing ??= userManager.signinSilent().finally(() => {
      renewing = undefined;
    }));
  const retry = createRenewalRetry(renew, sessionEnded.end);
  userManager.events.addSilentRenewError((error) => {
    if (renewalUnreachable(error)) {
      retry.start();
    } else {
      sessionEnded.end();
    }
  });
  return {
    userManager,
    sessionEnded,
    apiAuth: {
      accessToken: async () => {
        const user = await userManager.getUser();
        return user === null || user.expired === true ? undefined : user.access_token;
      },
      renew: async () => {
        try {
          return (await renew())?.access_token;
        } catch (error) {
          if (!renewalUnreachable(error)) {
            return undefined;
          }
          retry.start();
          // A TypeError, so the screen says Wallet Accountant can't be reached.
          throw new TypeError("Signing in can't be reached", { cause: error });
        }
      },
      sessionEnded: sessionEnded.end,
    },
  };
}
