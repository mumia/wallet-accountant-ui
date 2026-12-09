// What any read or write's failure means for the whole app, not one screen
// (realms spec, "Losing your place"): every failed query and mutation comes
// here from the query client (src/app/query-client.ts). Everything else is
// left to the screen that made the call.
import { isRegistrationRequired } from "../api/problem";

/** What the handler can find out and do, wired to the router in src/app/app.tsx. */
export interface ApiErrorActions {
  /** The path the app is at, or on its way to. */
  pathname(): string;
  /** Goes to /register, saying the User is no longer admitted to any Realm. */
  toRegister(): void;
}

/**
 * The pages that handle `registration-required` themselves: `/` sends the
 * Unregistered to /register (a first-timer, not someone who lost their
 * place), /join hands its code to /register, and /register is where they go.
 */
const firstRunPaths = new Set(["/", "/register", "/join"]);

/**
 * Handles `error` if it concerns the whole app: a 403 `registration-required`
 * means the User lost their last Admission, wherever they were, so they go to
 * redeem a new code.
 */
export function handleApiError(error: unknown, actions: ApiErrorActions): void {
  if (isRegistrationRequired(error) && !firstRunPaths.has(actions.pathname())) {
    actions.toRegister();
  }
}
