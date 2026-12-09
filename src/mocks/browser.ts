// Mock mode (`make dev-mock`, the e2e build): MSW serves /config.json and the
// API in the browser from the same handlers the tests use, and a signed-in User
// is put where oidc-client-ts keeps it, so the app starts without Zitadel or a
// backend. Only a `--mode mock` build includes this file.
//
// `?mock-scenario=new-user` (or `registered`, `household`, `unnamed`, `multi-realm`,
// `member-only`) on any page starts the
// tab's mock data over from that scenario (src/mocks/db.ts); the parameter is
// then removed from the address. `?mock-fail=<path end>:<count>` makes the next
// <count> API requests whose path ends that way fail with a 503;
// `?mock-fail=PATCH:<count>` (any method) fails the next <count> of that method.
// `?mock-member=Ana` adds a member named Ana to the User's first Household,
// after any `mock-scenario`; `?mock-member=` adds one with no name. It can be
// repeated.
// `?mock-invitation=Ana` adds an open Invitation to the User's first Household,
// issued an hour ago by the member named Ana (after any `mock-member`);
// `?mock-invitation=` by a member with no name, `?mock-invitation=me` by the
// User. It can be repeated.
// `?mock-remove-me=<household ID>:<count>` has a member remove the User from that
// Household after the next <count> reads of it, as if from another browser.
// `?mock-revoke-me` revokes the User's Admission to the Realm in the page's
// path (`/realms/<ID>/…`), as an Operator would from another browser; with no
// Realm left, they are Unregistered and every call under a Realm answers 403
// `registration-required`.
// `?mock-demote-me` has an Operator demote the User from another browser just
// before their next Operator-only call, which answers 403 `operator-required`.
// `?mock-others-leave` has the other members of a Household leave just before
// the User's next Remove or Leave in it: Remove gets 404, Leave 409 last-member.
// `?mock-old-rows` lists Transactions without `match_inseparable`, as a backend
// before v0.17.0 does.
// `?mock-history=<count>` adds that many Accepted rows to Main's October,
// "Albert Heijn 1" onwards, in Groceries, after any `mock-scenario`.
import { HttpResponse } from "msw";
import { setupWorker } from "msw/browser";
import { User } from "oidc-client-ts";

import {
  createMockDb,
  isScenario,
  withHistory,
  withInvitation,
  withDemotion,
  withMember,
  withoutAdmission,
} from "./db";
import { createHandlers } from "./handlers";
import { http } from "./http";

export const mockConfig = {
  apiBaseUrl: "/api",
  oidc: {
    issuer: "https://auth.mock.invalid",
    clientId: "mock-web",
    audience: "wallet-accountant",
    redirectPath: "/auth/callback",
    postLogoutRedirectPath: "/",
  },
};

export const mockUser = { sub: "mock-user", email: "sam@example.com", name: "Sam Example" };

function signIn(): void {
  const now = Math.floor(Date.now() / 1000);
  const dayLater = now + 24 * 60 * 60;
  const user = new User({
    access_token: "mock-access-token",
    token_type: "Bearer",
    scope: "openid profile email offline_access",
    expires_at: dayLater,
    profile: {
      ...mockUser,
      iss: mockConfig.oidc.issuer,
      aud: mockConfig.oidc.clientId,
      iat: now,
      exp: dayLater,
    },
  });
  // Where oidc-client-ts's WebStorageStateStore keeps the signed-in User.
  window.sessionStorage.setItem(
    `oidc.user:${mockConfig.oidc.issuer}:${mockConfig.oidc.clientId}`,
    user.toStorageString(),
  );
}

const scenarioParameter = "mock-scenario";
const failureParameter = "mock-fail";
const memberParameter = "mock-member";
const removalParameter = "mock-remove-me";
const invitationParameter = "mock-invitation";
const revocationParameter = "mock-revoke-me";
const demotionParameter = "mock-demote-me";
const othersLeaveParameter = "mock-others-leave";
const historyParameter = "mock-history";
const oldRowsParameter = "mock-old-rows";

export async function startMockApi(): Promise<void> {
  const db = createMockDb(window.sessionStorage);
  const url = new URL(window.location.href);
  const scenario = url.searchParams.get(scenarioParameter);
  if (scenario !== null) {
    db.reset(isScenario(scenario) ? scenario : undefined);
    url.searchParams.delete(scenarioParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  const failure = /^(.+):(\d+)$/.exec(url.searchParams.get(failureParameter) ?? "");
  if (failure?.[1] !== undefined && failure[2] !== undefined) {
    const remaining = Number(failure[2]);
    const isMethod = /^(GET|POST|PUT|PATCH|DELETE)$/.test(failure[1]);
    db.write({
      ...db.read(),
      failures: isMethod
        ? { method: failure[1], pathEnd: "", remaining }
        : { pathEnd: failure[1], remaining },
    });
    url.searchParams.delete(failureParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  const members = url.searchParams.getAll(memberParameter);
  if (members.length > 0) {
    db.write(members.reduce(withMember, db.read()));
    url.searchParams.delete(memberParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  const invitations = url.searchParams.getAll(invitationParameter);
  if (invitations.length > 0) {
    db.write(invitations.reduce(withInvitation, db.read()));
    url.searchParams.delete(invitationParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  const removal = /^(.+):(\d+)$/.exec(url.searchParams.get(removalParameter) ?? "");
  if (removal?.[1] !== undefined && removal[2] !== undefined) {
    db.write({
      ...db.read(),
      removal: { householdId: removal[1], remaining: Number(removal[2]) },
    });
    url.searchParams.delete(removalParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  if (url.searchParams.has(revocationParameter)) {
    const realmId = /^\/realms\/([^/]+)/.exec(url.pathname)?.[1];
    if (realmId !== undefined) {
      db.write(withoutAdmission(db.read(), decodeURIComponent(realmId)));
    }
    url.searchParams.delete(revocationParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  if (url.searchParams.has(demotionParameter)) {
    db.write(withDemotion(db.read()));
    url.searchParams.delete(demotionParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  const history = Number(url.searchParams.get(historyParameter) ?? "0");
  if (history > 0) {
    db.write(withHistory(db.read(), history));
    url.searchParams.delete(historyParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  if (url.searchParams.has(othersLeaveParameter)) {
    db.write({ ...db.read(), othersLeave: true });
    url.searchParams.delete(othersLeaveParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  if (url.searchParams.has(oldRowsParameter)) {
    db.write({ ...db.read(), oldRows: true });
    url.searchParams.delete(oldRowsParameter);
    window.history.replaceState(window.history.state, "", url);
  }
  const worker = setupWorker(
    http.untyped.get("/config.json", () => HttpResponse.json(mockConfig)),
    ...createHandlers(db),
  );
  // Everything else (the app's own files) goes to the server as usual.
  await worker.start({ onUnhandledFrame: "bypass", quiet: true });
  signIn();
}
