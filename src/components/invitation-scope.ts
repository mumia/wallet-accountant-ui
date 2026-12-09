import type { QueryFunction, QueryKey } from "@tanstack/react-query";

import type { components } from "../api/schema.gen";

type InvitationList = components["schemas"]["InvitationList"];
type IssuedInvitation = components["schemas"]["IssuedInvitation"];

/** The words the Invitation components show, already in the scope's language. */
export interface InvitationText {
  /** The section's heading, which also names its table. */
  title: string;
  empty: string;
  invite: string;
  you: string;
  noName: string;
  columns: { issuedBy: string; issued: string; expires: string; actions: string };
  revoke: string;
  /** The Revoke button's hidden rest: which Invitation it revokes. */
  revokeFor: (issuer: string, issued: string) => string;
  inviteDialog: {
    title: string;
    /** Step 1: what redeeming the code does. */
    description: string;
    cancel: string;
    create: string;
    creating: string;
    link: string;
    code: string;
    copyLink: string;
    copyCode: string;
    copied: string;
    /** Step 2: it works once, until `expires`, and the code shows only now. */
    warning: (expires: string) => string;
    done: string;
  };
  revokeDialog: {
    title: string;
    description: string;
    cancel: string;
    confirm: string;
    revoking: string;
    /** The toast when the Invitation was no longer open. */
    gone: string;
  };
}

/**
 * Where Invitations are issued (realms spec, "Realm settings: Invitations"):
 * a Household's or a Realm's. The Invitation components take one and work the
 * same for both.
 */
export interface InvitationScope<Key extends QueryKey = QueryKey> {
  /** The open Invitations' query; issuing and revoking refresh it by its key. */
  list: { queryKey: Key; queryFn: QueryFunction<InvitationList, Key> };
  /** Issues an Invitation; the code is in this answer only. */
  issue: () => Promise<IssuedInvitation>;
  /** Revokes an open Invitation. */
  revoke: (invitationId: string) => Promise<void>;
  text: InvitationText;
}

/** `scope` as it is, typed with its list query's own key. */
export function invitationScope<Key extends QueryKey>(
  scope: InvitationScope<Key>,
): InvitationScope<Key> {
  return scope;
}
