// The mock API's Admissions and Operators (ADR-0030 in wallet-accountant):
// listing who is admitted to a Realm, promoting and demoting Operators, and
// revoking an Admission, each with the backend's checks in its order
// (../wallet-accountant/internal/households/app/realms.go, admissions.go) and
// the Realm Notification it raises. `realmGuard` has answered 404 for a Realm
// the mock User isn't admitted to.
import type { components } from "../api/schema.gen";
import {
  householdMembers,
  invitingHousehold,
  knownRealmOf,
  mockUserId,
  neighbourHousehold,
  realmOf,
  secondHousehold,
  seededHousehold,
  withRealm,
  type MockDb,
  type MockState,
} from "./db";
import { http } from "./http";
import { operatorRefusal } from "./realm-handlers";

type Admission = components["schemas"]["Admission"];
type Notification = components["schemas"]["Notification"];
type UserRef = components["schemas"]["UserRef"];
type Problem = components["schemas"]["Problem"];
type Household = components["schemas"]["Household"];

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

// The backend's problems, word for word
// (../wallet-accountant/internal/households/adapters/http/operators.go).
const lastOperator: Problem = {
  type: "/problems/last-operator",
  title: "Last Operator",
  status: 409,
  detail: "The Realm's last Operator can't be demoted: promote another first.",
};
const operatorAdmission: Problem = {
  type: "/problems/operator-admission",
  title: "Operator's Admission",
  status: 409,
  detail: "An Operator's Admission can't be revoked: demote them first.",
};
/** Revoking the Admission of `household`'s last member, which names it. */
const lastMember = ({ household_id, name }: Household): Problem => ({
  type: "/problems/last-member",
  title: "Last member",
  status: 409,
  detail: `The User is the last member of the Household "${name}" (${household_id}): nothing was revoked, so it isn't left without members.`,
});

/** When the mock User was admitted to a Realm whose record doesn't say. */
export const mockAdmittedAt = "2026-01-01T08:00:00Z";

/** Everyone admitted to `realmId`, oldest first, the mock User included. */
export function realmAdmissions(state: MockState, realmId: string): Admission[] {
  const realm = realmOf(state, realmId);
  if (realm === undefined) {
    return [];
  }
  const me: Admission = {
    user_id: mockUserId,
    ...(state.displayName === undefined ? {} : { display_name: state.displayName }),
    admitted_at: mockAdmittedAt,
    is_operator: realm.isOperator,
  };
  return [me, ...(realm.admissions ?? [])].sort((a, b) =>
    a.admitted_at.localeCompare(b.admitted_at),
  );
}

/** `userId`'s Admission to `realmId`, if they have one. */
const admissionOf = (state: MockState, realmId: string, userId: string) =>
  realmAdmissions(state, realmId).find(({ user_id }) => user_id === userId);

/** An admitted User as a Notification names them. */
const userRef = ({ user_id, display_name }: Admission): UserRef => ({
  user_id,
  ...(display_name === undefined ? {} : { display_name }),
});

/** The mock User as a Notification names them, as the actor. */
const meRef = (state: MockState): UserRef => ({
  user_id: mockUserId,
  ...(state.displayName === undefined ? {} : { display_name: state.displayName }),
});

/** `state` with `userId` an Operator of `realmId`, or no longer one. */
function withOperator(
  state: MockState,
  realmId: string,
  userId: string,
  isOperator: boolean,
): MockState {
  return withRealm(state, realmId, (realm) =>
    userId === mockUserId
      ? { ...realm, isOperator }
      : {
          ...realm,
          admissions: (realm.admissions ?? []).map((admission) =>
            admission.user_id === userId ? { ...admission, is_operator: isOperator } : admission,
          ),
        },
  );
}

/**
 * `state` with a Realm Notification raised in `realmId`, newest first, unread
 * by the mock User (ticket 09's Realm Notifications list them).
 */
export function withRealmNotification(
  state: MockState,
  realmId: string,
  notification: Omit<Notification, "notification_id" | "created_at" | "read">,
): MockState {
  const raised: Notification = {
    notification_id: crypto.randomUUID(),
    ...notification,
    created_at: new Date().toISOString(),
    read: false,
  };
  return withRealm(state, realmId, (realm) => ({
    ...realm,
    realmNotifications: [raised, ...(realm.realmNotifications ?? [])],
  }));
}

/**
 * The Households of `realmId` that `userId` is a member of: the mock User's
 * own there, and the seeded ones of that Realm they may not belong to.
 */
function householdsOf(state: MockState, realmId: string, userId: string): Household[] {
  const known = [
    ...(realmOf(state, realmId)?.households ?? []),
    ...[seededHousehold, secondHousehold, invitingHousehold, neighbourHousehold].filter(
      ({ household_id }) => knownRealmOf(state, household_id) === realmId,
    ),
  ];
  return known.filter(
    (household, index) =>
      known.findIndex(({ household_id }) => household_id === household.household_id) === index &&
      householdMembers(state, household.household_id).some(({ user_id }) => user_id === userId),
  );
}

/**
 * `state` without `admission`'s User in `householdId`, which raises the usual
 * `MEMBER_REMOVED` there, the mock User as `removed_by`.
 */
function withMemberRemoved(state: MockState, householdId: string, admission: Admission): MockState {
  const removed: Notification = {
    notification_id: crypto.randomUUID(),
    kind: "MEMBER_REMOVED",
    member: userRef(admission),
    removed_by: meRef(state),
    created_at: new Date().toISOString(),
    read: false,
  };
  return {
    ...state,
    members: {
      ...state.members,
      [householdId]: householdMembers(state, householdId).filter(
        ({ user_id }) => user_id !== admission.user_id,
      ),
    },
    notifications: {
      ...state.notifications,
      [householdId]: [removed, ...(state.notifications?.[householdId] ?? [])],
    },
  };
}

export function admissionHandlers(db: MockDb) {
  /** The Realm's 404, then the Operator's 403, as every one of these checks first. */
  const refusal = (realmId: string): Problem | undefined =>
    realmOf(db.read(), realmId) === undefined ? notFound : operatorRefusal(db, realmId);

  return [
    http.get("/realms/{realm_id}/admissions", ({ params, response }) => {
      const refused = refusal(params.realm_id);
      if (refused !== undefined) {
        return refused.status === 403 ? response(403).json(refused) : response(404).json(refused);
      }
      return response(200).json({ items: realmAdmissions(db.read(), params.realm_id) });
    }),

    // Then the Admission; promoting an Operator again records nothing.
    http.put("/realms/{realm_id}/operators/{user_id}", ({ params, response }) => {
      const refused = refusal(params.realm_id);
      if (refused !== undefined) {
        return refused.status === 403 ? response(403).json(refused) : response(404).json(refused);
      }
      const state = db.read();
      const admission = admissionOf(state, params.realm_id, params.user_id);
      if (admission === undefined) {
        return response(404).json(notFound);
      }
      if (!admission.is_operator) {
        db.write(
          withRealmNotification(
            withOperator(state, params.realm_id, params.user_id, true),
            params.realm_id,
            { kind: "OPERATOR_PROMOTED", member: userRef(admission), promoted_by: meRef(state) },
          ),
        );
      }
      return response(204).empty();
    }),

    // Then the Admission, whether they're an Operator, whether they're the
    // last member of a Household of theirs; refused as a whole.
    http.delete("/realms/{realm_id}/admissions/{user_id}", ({ params, response }) => {
      const refused = refusal(params.realm_id);
      if (refused !== undefined) {
        return refused.status === 403 ? response(403).json(refused) : response(404).json(refused);
      }
      const state = db.read();
      const admission = admissionOf(state, params.realm_id, params.user_id);
      if (admission === undefined) {
        return response(404).json(notFound);
      }
      if (admission.is_operator) {
        return response(409).json(operatorAdmission);
      }
      const theirs = householdsOf(state, params.realm_id, params.user_id);
      const lastOf = theirs.find(
        ({ household_id }) => householdMembers(state, household_id).length <= 1,
      );
      if (lastOf !== undefined) {
        return response(409).json(lastMember(lastOf));
      }
      const revoked = withRealm(
        theirs.reduce(
          (next, household) => withMemberRemoved(next, household.household_id, admission),
          state,
        ),
        params.realm_id,
        (realm) => ({
          ...realm,
          admissions: (realm.admissions ?? []).filter(({ user_id }) => user_id !== params.user_id),
        }),
      );
      db.write(
        withRealmNotification(revoked, params.realm_id, {
          kind: "ADMISSION_REVOKED",
          member: userRef(admission),
          revoked_by: meRef(state),
        }),
      );
      return response(204).empty();
    }),

    // Then whether they're an Operator, then whether they're the last one.
    http.delete("/realms/{realm_id}/operators/{user_id}", ({ params, response }) => {
      const refused = refusal(params.realm_id);
      if (refused !== undefined) {
        return refused.status === 403 ? response(403).json(refused) : response(404).json(refused);
      }
      const state = db.read();
      const admissions = realmAdmissions(state, params.realm_id);
      const admission = admissions.find(({ user_id }) => user_id === params.user_id);
      if (admission?.is_operator !== true) {
        return response(404).json(notFound);
      }
      if (admissions.filter(({ is_operator }) => is_operator).length === 1) {
        return response(409).json(lastOperator);
      }
      db.write(
        withRealmNotification(
          withOperator(state, params.realm_id, params.user_id, false),
          params.realm_id,
          { kind: "OPERATOR_DEMOTED", member: userRef(admission), demoted_by: meRef(state) },
        ),
      );
      return response(204).empty();
    }),
  ];
}
