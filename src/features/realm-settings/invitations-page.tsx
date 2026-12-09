import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { noContent, unwrap } from "../../api/unwrap";
import { invitationScope } from "../../components/invitation-scope";
import { OpenInvitations } from "../../components/open-invitations";
import { useRealmId } from "../../lib/realm-id";
import { RealmSettingsPage } from "./realm-settings-page";

/**
 * Realm settings' Invitations (realms spec, "Realm settings: Invitations"):
 * the Realm's open Invitations, issued and revoked as a Household's are. Each
 * admits its redeemer to the Realm alone.
 */
export function InvitationsPage() {
  const { t } = useTranslation("realms");
  const scope = useRealmInvitations();
  return (
    <RealmSettingsPage title={t("invitations.title")}>
      <OpenInvitations scope={scope} />
    </RealmSettingsPage>
  );
}

/** Invitations to the Realm, Operators only, in the `realms` strings. */
function useRealmInvitations() {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api, fetchClient } = useApi();
  const params = { path: { realm_id: realmId } };
  // The Realm's layout route has read it.
  const { data: realm } = api.useSuspenseQuery("get", "/realms/{realm_id}", { params });

  return invitationScope({
    list: api.queryOptions("get", "/realms/{realm_id}/invitations", { params }),
    issue: async () => unwrap(await fetchClient.POST("/realms/{realm_id}/invitations", { params })),
    revoke: async (invitationId) => {
      noContent(
        await fetchClient.DELETE("/realms/{realm_id}/invitations/{invitation_id}", {
          params: { path: { realm_id: realmId, invitation_id: invitationId } },
        }),
      );
    },
    text: {
      title: t("invitations.open"),
      empty: t("invitations.empty"),
      invite: t("invitations.invite"),
      you: t("invitations.you"),
      noName: t("invitations.noName"),
      columns: {
        issuedBy: t("invitations.columns.issuedBy"),
        issued: t("invitations.columns.issued"),
        expires: t("invitations.columns.expires"),
        actions: t("invitations.columns.actions"),
      },
      revoke: t("invitations.revoke"),
      revokeFor: (issuer, issued) => t("invitations.revokeFor", { issuer, issued }),
      inviteDialog: {
        title: t("invitations.inviteDialog.title", { realm: realm.name }),
        description: t("invitations.inviteDialog.description", { realm: realm.name }),
        cancel: t("invitations.inviteDialog.cancel"),
        create: t("invitations.inviteDialog.create"),
        creating: t("invitations.inviteDialog.creating"),
        link: t("invitations.inviteDialog.link"),
        code: t("invitations.inviteDialog.code"),
        copyLink: t("invitations.inviteDialog.copyLink"),
        copyCode: t("invitations.inviteDialog.copyCode"),
        copied: t("invitations.inviteDialog.copied"),
        warning: (expires) => t("invitations.inviteDialog.warning", { expires }),
        done: t("invitations.inviteDialog.done"),
      },
      revokeDialog: {
        title: t("invitations.revokeDialog.title"),
        description: t("invitations.revokeDialog.description"),
        cancel: t("invitations.revokeDialog.cancel"),
        confirm: t("invitations.revokeDialog.confirm"),
        revoking: t("invitations.revokeDialog.revoking"),
        gone: t("invitations.revokeDialog.gone"),
      },
    },
  });
}
