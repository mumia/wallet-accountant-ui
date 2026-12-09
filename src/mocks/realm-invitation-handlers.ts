// The mock API's Invitations to a Realm (ADR-0030 in wallet-accountant):
// issue one, list the open ones without their codes, and revoke one, shaped
// like a Household's (invitation-handlers.ts), Operators only. `realmGuard`
// has already answered 404 for a Realm the User isn't admitted to. Redeeming a
// code is `POST /registrations` and `POST /redemptions` in realm-handlers.ts,
// which use `realmInvitationByCode` and `withRealmInvitationRedeemed`.
import type { components } from "../api/schema.gen";
import {
  invitationLifetimeMs,
  isOpen,
  mockUserId,
  randomInvitationCode,
  realmOf,
  type InvitationRecord,
  type MockDb,
  type MockState,
} from "./db";
import { http } from "./http";
import { operatorRefusal } from "./realm-handlers";

type Problem = components["schemas"]["Problem"];
type Invitation = components["schemas"]["Invitation"];

const notFound: Problem = { type: "about:blank", title: "Not Found", status: 404 };

/** A Realm's Invitations as the mock keeps them now, open or not. */
function realmInvitations(state: MockState, realmId: string): InvitationRecord[] {
  return state.realmInvitations?.[realmId] ?? [];
}

/** `state` with `realmId`'s Invitations replaced by `invitations`. */
function withRealmInvitations(
  state: MockState,
  realmId: string,
  invitations: InvitationRecord[],
): MockState {
  return { ...state, realmInvitations: { ...state.realmInvitations, [realmId]: invitations } };
}

/** The Realm an open Invitation issued with `code` admits to, if there is one. */
export function realmInvitationByCode(state: MockState, code: string): string | undefined {
  return Object.entries(state.realmInvitations ?? {}).find(([, invitations]) =>
    invitations.some((invitation) => invitation.code === code && isOpen(invitation)),
  )?.[0];
}

/** `state` with the Realm Invitation issued with `code` redeemed: it is no longer open. */
export function withRealmInvitationRedeemed(state: MockState, code: string): MockState {
  const realmId = realmInvitationByCode(state, code);
  if (realmId === undefined) {
    return state;
  }
  return withRealmInvitations(
    state,
    realmId,
    realmInvitations(state, realmId).map((invitation) =>
      invitation.code === code ? { ...invitation, closed: "redeemed" } : invitation,
    ),
  );
}

/** An open Invitation as the API lists it: who issued it, by their name as it is now, and no code. */
function listed(state: MockState, realmId: string, record: InvitationRecord): Invitation {
  const name =
    record.issued_by === mockUserId
      ? state.displayName
      : realmOf(state, realmId)?.admissions?.find(({ user_id }) => user_id === record.issued_by)
          ?.display_name;
  return {
    invitation_id: record.invitation_id,
    issued_by: {
      user_id: record.issued_by,
      ...(name === undefined ? {} : { display_name: name }),
    },
    issued_at: record.issued_at,
    expires_at: record.expires_at,
  };
}

export function realmInvitationHandlers(db: MockDb) {
  const invitationsPath = "/realms/{realm_id}/invitations";
  return [
    http.post(invitationsPath, ({ params, request, response }) => {
      if (realmOf(db.read(), params.realm_id) === undefined) {
        return response(404).json(notFound);
      }
      const refusal = operatorRefusal(db, params.realm_id);
      if (refusal !== undefined) {
        return response(403).json(refusal);
      }
      const state = db.read();
      const invitations = realmInvitations(state, params.realm_id);
      const key = request.headers.get("Idempotency-Key") ?? undefined;
      // A replay with the same Idempotency-Key returns the same code.
      const replayed =
        key === undefined
          ? undefined
          : invitations.find(({ idempotency_key }) => idempotency_key === key);
      const issuedAt = new Date();
      const invitation: InvitationRecord = replayed ?? {
        invitation_id: crypto.randomUUID(),
        code: randomInvitationCode(),
        issued_by: mockUserId,
        issued_at: issuedAt.toISOString(),
        expires_at: new Date(issuedAt.getTime() + invitationLifetimeMs).toISOString(),
        ...(key === undefined ? {} : { idempotency_key: key }),
      };
      if (replayed === undefined) {
        db.write(withRealmInvitations(state, params.realm_id, [...invitations, invitation]));
      }
      return response(201).json({
        invitation_id: invitation.invitation_id,
        code: invitation.code,
        expires_at: invitation.expires_at,
      });
    }),

    http.get(invitationsPath, ({ params, response }) => {
      if (realmOf(db.read(), params.realm_id) === undefined) {
        return response(404).json(notFound);
      }
      const refusal = operatorRefusal(db, params.realm_id);
      if (refusal !== undefined) {
        return response(403).json(refusal);
      }
      const state = db.read();
      // Oldest first, as issued; expired ones drop out of the list.
      const items = realmInvitations(state, params.realm_id)
        .filter((invitation) => isOpen(invitation))
        .map((invitation) => listed(state, params.realm_id, invitation));
      return response(200).json({ items });
    }),

    http.delete(`${invitationsPath}/{invitation_id}`, ({ params, response }) => {
      if (realmOf(db.read(), params.realm_id) === undefined) {
        return response(404).json(notFound);
      }
      const refusal = operatorRefusal(db, params.realm_id);
      if (refusal !== undefined) {
        return response(403).json(refusal);
      }
      const state = db.read();
      const invitations = realmInvitations(state, params.realm_id);
      const invitation = invitations.find(
        ({ invitation_id }) => invitation_id === params.invitation_id,
      );
      // Redeemed, revoked or expired: no longer open.
      if (invitation === undefined || !isOpen(invitation)) {
        return response(404).json(notFound);
      }
      db.write(
        withRealmInvitations(
          state,
          params.realm_id,
          invitations.map((candidate) =>
            candidate === invitation ? { ...candidate, closed: "revoked" } : candidate,
          ),
        ),
      );
      return response(204).empty();
    }),
  ];
}
