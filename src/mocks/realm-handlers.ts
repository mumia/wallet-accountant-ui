// The mock API's Realms (ADR-0030 in wallet-accountant): the caller's Realms,
// redeeming every kind of Invitation code, as a new User or an existing one,
// and the Households of a Realm. `realmGuard` answers for every path under a
// Realm the caller isn't admitted to, so the other handlers check only the
// Household.
import { HttpResponse } from "msw";

import type { components } from "../api/schema.gen";
import {
  findHousehold,
  fixedInvitationCodes,
  householdMembers,
  internalCategories,
  isHouseholdMember,
  isRegistered,
  knownRealmName,
  knownRealmOf,
  mockUserId,
  realmOf,
  realmOut,
  withRealm,
  type FixedInvitation,
  type MockDb,
  type MockState,
} from "./db";
import { badRequest, http } from "./http";
import { invitationByCode, withRedeemed } from "./invitation-handlers";
import { realmInvitationByCode, withRealmInvitationRedeemed } from "./realm-invitation-handlers";

type Problem = components["schemas"]["Problem"];
type Household = components["schemas"]["Household"];
type Redemption = components["schemas"]["Redemption"];

// The backend's problems, word for word
// (../wallet-accountant/internal/households/adapters/http/handler.go, redemptions.go).
export const registrationRequired: Problem = {
  type: "/problems/registration-required",
  title: "Registration required",
  status: 403,
  detail: "Redeem an Invitation to become a User.",
};
export const blankDisplayName: Problem = {
  type: "/problems/invalid-user",
  title: "Invalid User",
  status: 422,
  detail: "The display name must not be blank.",
};
const invalidInvitation: Problem = {
  type: "/problems/invalid-invitation",
  title: "Invalid Invitation code",
  status: 422,
  detail: "The Invitation code is unknown, expired, revoked, superseded or already used.",
};
const realmNameRequired: Problem = {
  type: "/problems/realm-name-required",
  title: "Realm name required",
  status: 422,
  detail:
    "This is a Realm's bootstrap Invitation: name the Realm with realm_name. The code is still unused.",
};
const invalidRealm: Problem = {
  type: "/problems/invalid-realm",
  title: "Invalid Realm",
  status: 422,
  detail: "The Realm's name must not be blank.",
};
const alreadyAMember: Problem = {
  type: "/problems/already-a-member",
  title: "Already a member",
  status: 409,
  detail: "You are already a member of this Household. The Invitation code is still unused.",
};
const alreadyAdmitted: Problem = {
  type: "/problems/already-admitted",
  title: "Already admitted",
  status: 409,
  detail: "You are already admitted to this Realm. The Invitation code is still unused.",
};
const alreadyOperator: Problem = {
  type: "/problems/already-operator",
  title: "Already an Operator",
  status: 409,
  detail: "You are already an Operator of this Realm. The recovery code is still unused.",
};
const alreadyRegistered: Problem = {
  type: "/problems/already-registered",
  title: "Already registered",
  status: 409,
  detail:
    "This identity is already a User admitted to a Realm. Redeem the code with POST /redemptions.",
};
export const operatorRequired: Problem = {
  type: "/problems/operator-required",
  title: "Operator required",
  status: 403,
  detail: "Only an Operator of the Realm may do this.",
};
const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

/**
 * The 403 `operator-required` every Operator-only operation of `realmId`
 * answers someone admitted who isn't one of its Operators, or undefined for
 * an Operator. `realmGuard` has already answered 404 for anyone not admitted.
 * A pending `?mock-demote-me` demotes the mock User here, first.
 */
export function operatorRefusal(db: MockDb, realmId: string): Problem | undefined {
  let state = db.read();
  if (state.demotion === true) {
    state = withRealm({ ...state, demotion: false }, realmId, (realm) => ({
      ...realm,
      isOperator: false,
    }));
    db.write(state);
  }
  return realmOf(state, realmId)?.isOperator === true ? undefined : operatorRequired;
}

/** What an unused code redeems, if it is one: a fixed code, or one a member or an Operator issued. */
function invitationFor(state: MockState, code: string): FixedInvitation | undefined {
  if (Object.hasOwn(fixedInvitationCodes, code)) {
    return state.redeemedCodes?.includes(code) === true
      ? undefined
      : fixedInvitationCodes[code as keyof typeof fixedInvitationCodes];
  }
  const toRealm = realmInvitationByCode(state, code);
  if (toRealm !== undefined) {
    return { kind: "REALM", realmId: toRealm };
  }
  const issued = invitationByCode(state, code);
  const realmId =
    issued === undefined ? undefined : knownRealmOf(state, issued.household.household_id);
  return issued === undefined || realmId === undefined
    ? undefined
    : { kind: "HOUSEHOLD", realmId, household: issued.household };
}

/** `state` with the mock User the newest member of `householdId`. */
function withMe(state: MockState, householdId: string): MockState {
  const others = householdMembers(state, householdId).filter(
    ({ user_id }) => user_id !== mockUserId,
  );
  const me = { user_id: mockUserId, joined_at: new Date().toISOString() };
  return { ...state, members: { ...state.members, [householdId]: [...others, me] } };
}

/** `state` with `household` the mock User's newest in `realmId`, and theirs to keep books in. */
export function withHousehold(state: MockState, realmId: string, household: Household): MockState {
  return {
    ...withRealm(withMe(state, household.household_id), realmId, (realm) => ({
      ...realm,
      households: [...realm.households, household],
    })),
    categories: {
      ...state.categories,
      [household.household_id]: state.categories[household.household_id] ?? internalCategories(),
    },
  };
}

/**
 * Redeems `code` for the mock User (`createRedemption`, and `createRegistration`
 * once the identity is a User), in the backend's order: the code, the
 * Admission, then what its kind does. A refusal leaves `state` as it was.
 */
function redeem(
  state: MockState,
  code: string,
  realmName: string | undefined,
): { state: MockState; redemption: Redemption } | { problem: Problem } {
  const invitation = invitationFor(state, code);
  if (invitation === undefined) {
    return { problem: invalidInvitation };
  }
  const { realmId } = invitation;
  const admitted = realmOf(state, realmId) !== undefined;
  if (invitation.kind === "REALM" && admitted) {
    return { problem: alreadyAdmitted };
  }
  let next: MockState = admitted
    ? state
    : {
        ...state,
        realms: [
          ...state.realms,
          { id: realmId, name: knownRealmName(state, realmId), isOperator: false, households: [] },
        ],
      };
  switch (invitation.kind) {
    case "BOOTSTRAP": {
      if (realmName === undefined) {
        return { problem: realmNameRequired };
      }
      const name = realmName.trim();
      if (name === "") {
        return { problem: invalidRealm };
      }
      next = withRealm(next, realmId, (realm) => ({ ...realm, name, isOperator: true }));
      break;
    }
    case "RECOVERY":
      if (realmOf(state, realmId)?.isOperator === true) {
        return { problem: alreadyOperator };
      }
      next = withRealm(next, realmId, (realm) => ({ ...realm, isOperator: true }));
      break;
    case "REALM":
      next = withRealmInvitationRedeemed(next, code);
      break;
    case "HOUSEHOLD":
      if (isHouseholdMember(state, invitation.household.household_id)) {
        return { problem: alreadyAMember };
      }
      next = withHousehold(withRedeemed(next, code), realmId, invitation.household);
      break;
  }
  if (Object.hasOwn(fixedInvitationCodes, code)) {
    next = { ...next, redeemedCodes: [...(next.redeemedCodes ?? []), code] };
  }
  const realm = realmOf(next, realmId);
  if (realm === undefined) {
    return { problem: invalidInvitation };
  }
  return {
    state: next,
    redemption: {
      realm: realmOut(realm),
      ...(invitation.kind === "HOUSEHOLD" ? { household: invitation.household } : {}),
    },
  };
}

/** The request schema's bounds for `realm_name` (1–200), checked first, as in the backend. */
const realmNameOutOfBounds = (realmName: string | undefined) =>
  realmName !== undefined && (realmName.length === 0 || realmName.length > 200);

/**
 * Every path under a Realm the caller isn't admitted to is 404, so Realms
 * can't be discovered; so is a Household of another Realm under this one. An
 * Unregistered caller gets 404 for the Realm itself and 403
 * `registration-required` under it.
 */
export function realmGuard(db: MockDb) {
  const guard = (realmId: string, householdId: string | undefined, under: boolean) => {
    const state = db.read();
    if (!isRegistered(state)) {
      return under ? HttpResponse.json(registrationRequired, { status: 403 }) : notFoundResponse();
    }
    const realm = realmOf(state, realmId);
    if (realm === undefined) {
      return notFoundResponse();
    }
    if (
      householdId !== undefined &&
      findHousehold(state, householdId) !== undefined &&
      !realm.households.some(({ household_id }) => household_id === householdId)
    ) {
      return notFoundResponse();
    }
    return undefined;
  };
  const notFoundResponse = () => HttpResponse.json(notFound, { status: 404 });
  const param = (value: string | readonly string[] | undefined) =>
    typeof value === "string" ? value : undefined;
  return [
    http.untyped.all("*/api/realms/:realmId", ({ params }) =>
      guard(param(params["realmId"]) ?? "", undefined, false),
    ),
    http.untyped.all("*/api/realms/:realmId/households/:householdId", ({ params }) =>
      guard(param(params["realmId"]) ?? "", param(params["householdId"]), true),
    ),
    http.untyped.all("*/api/realms/:realmId/households/:householdId/*", ({ params }) =>
      guard(param(params["realmId"]) ?? "", param(params["householdId"]), true),
    ),
    http.untyped.all("*/api/realms/:realmId/*", ({ params }) =>
      guard(param(params["realmId"]) ?? "", undefined, true),
    ),
  ];
}

export function realmHandlers(db: MockDb) {
  return [
    http.get("/realms", ({ response }) => {
      const state = db.read();
      return isRegistered(state)
        ? response(200).json({ items: state.realms.map(realmOut) })
        : response(403).json(registrationRequired);
    }),

    http.get("/realms/{realm_id}", ({ params, response }) => {
      const realm = realmOf(db.read(), params.realm_id);
      return realm === undefined
        ? response(404).json(notFound)
        : response(200).json(realmOut(realm));
    }),

    // In the backend's order: the body's schema, the Realm, the Operator, the name.
    http.patch("/realms/{realm_id}", async ({ params, request, response }) => {
      const { name } = await request.json();
      if (realmNameOutOfBounds(name)) {
        return response.untyped(badRequest("Invalid value for: name."));
      }
      if (realmOf(db.read(), params.realm_id) === undefined) {
        return response(404).json(notFound);
      }
      const refusal = operatorRefusal(db, params.realm_id);
      if (refusal !== undefined) {
        return response(403).json(refusal);
      }
      const trimmed = name.trim();
      if (trimmed === "") {
        return response(422).json(invalidRealm);
      }
      const next = withRealm(db.read(), params.realm_id, (realm) => ({ ...realm, name: trimmed }));
      db.write(next);
      const realm = realmOf(next, params.realm_id);
      return realm === undefined
        ? response(404).json(notFound)
        : response(200).json(realmOut(realm));
    }),

    http.get("/realms/{realm_id}/households", ({ params, response }) => {
      const realm = realmOf(db.read(), params.realm_id);
      return realm === undefined
        ? response(404).json(notFound)
        : response(200).json({ items: realm.households });
    }),

    http.post("/realms/{realm_id}/households", async ({ params, request, response }) => {
      const state = db.read();
      if (realmOf(state, params.realm_id) === undefined) {
        return response(404).json(notFound);
      }
      const { name, base_currency } = await request.json();
      if (name.trim() === "") {
        return response(422).json({
          type: "/problems/invalid-household",
          title: "Invalid Household",
          status: 422,
          detail: "The name must not be blank.",
        });
      }
      const household = { household_id: crypto.randomUUID(), name, base_currency };
      db.write(withHousehold(state, params.realm_id, household));
      return response(201).json(household);
    }),

    http.post("/registrations", async ({ request, response }) => {
      const { invitation_code, display_name, realm_name } = await request.json();
      // The request schema (display_name required, 1–64) is checked before
      // anything else, as in the backend. A body from before v0.4.0 has none.
      if (
        typeof display_name !== "string" ||
        display_name.length === 0 ||
        display_name.length > 64
      ) {
        return response.untyped(badRequest("Invalid value for: display_name."));
      }
      if (realmNameOutOfBounds(realm_name)) {
        return response.untyped(badRequest("Invalid value for: realm_name."));
      }
      const state = db.read();
      if (isRegistered(state)) {
        return response(409).json(alreadyRegistered);
      }
      if (invitationFor(state, invitation_code) === undefined) {
        return response(422).json(invalidInvitation);
      }
      const displayName = display_name.trim();
      if (displayName === "") {
        return response(422).json(blankDisplayName);
      }
      const redeemed = redeem({ ...state, displayName }, invitation_code, realm_name);
      if ("problem" in redeemed) {
        return response(redeemed.problem.status === 409 ? 409 : 422).json(redeemed.problem);
      }
      db.write(redeemed.state);
      return response(201).json(redeemed.redemption);
    }),

    http.post("/redemptions", async ({ request, response }) => {
      const { invitation_code, realm_name } = await request.json();
      if (realmNameOutOfBounds(realm_name)) {
        return response.untyped(badRequest("Invalid value for: realm_name."));
      }
      const state = db.read();
      if (!isRegistered(state)) {
        return response(403).json(registrationRequired);
      }
      const redeemed = redeem(state, invitation_code, realm_name);
      if ("problem" in redeemed) {
        return response(redeemed.problem.status === 409 ? 409 : 422).json(redeemed.problem);
      }
      db.write(redeemed.state);
      return response(201).json(redeemed.redemption);
    }),
  ];
}
