// What any read or write's failure means for the whole app, not one screen
// (realms spec, "Losing your place"): every failed query and mutation comes
// here from the query client (src/app/query-client.ts). Everything else is
// left to the screen that made the call.
import { isOperatorRequired, isRegistrationRequired } from "../api/problem";

/** What the handler can find out and do, wired to the router in src/app/app.tsx. */
export interface ApiErrorActions {
  /** The path the app is at, or on its way to. */
  pathname(): string;
  /** Goes to /register, saying the User is no longer admitted to any Realm. */
  toRegister(): void;
  /** Reads `listRealms` and `getRealm` again, so whatever shows who is an Operator catches up. */
  refreshRealms(): void;
  /** Leaves Realm settings for the Realm, saying the User is no longer its Operator. */
  leaveRealmSettings(realmId: string): void;
}

/** The Realm whose settings `pathname` is in: `/realms/{id}/settings` and under. */
const realmSettings = /^\/realms\/([^/]+)\/settings(?:\/|$)/;

/**
 * The pages that handle `registration-required` themselves: `/` sends the
 * Unregistered to /register (a first-timer, not someone who lost their
 * place), /join hands its code to /register, and /register is where they go.
 */
const firstRunPaths = new Set(["/", "/register", "/join"]);

/**
 * Handles `error` if it concerns the whole app: a 403 `registration-required`
 * means the User lost their last Admission, wherever they were, so they go to
 * redeem a new code. A 403 `operator-required` means they're no longer an
 * Operator of the Realm: the Realms are read again, and from Realm settings
 * they go to the Realm.
 */
export function handleApiError(error: unknown, actions: ApiErrorActions): void {
  const pathname = actions.pathname();
  if (isRegistrationRequired(error) && !firstRunPaths.has(pathname)) {
    actions.toRegister();
  }
  if (isOperatorRequired(error)) {
    actions.refreshRealms();
    const realmId = realmSettings.exec(pathname)?.[1];
    if (realmId !== undefined) {
      actions.leaveRealmSettings(decodeURIComponent(realmId));
    }
  }
}
