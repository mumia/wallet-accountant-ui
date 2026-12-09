import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { noContent, unwrap } from "../../api/unwrap";
import { invitationScope } from "../../components/invitation-scope";
import { useRealmId } from "../../lib/realm-id";

/**
 * The Members screen's Invitations (spec, "Members screen"): to the
 * Household, whose redeemer is admitted to its Realm too (realms spec), in the
 * `members` strings.
 */
export function useHouseholdInvitations(householdId: string) {
  const realmId = useRealmId();
  const { t } = useTranslation("members");
  const { api, fetchClient } = useApi();
  const params = { path: { realm_id: realmId, household_id: householdId } };
  // The shell has read both already.
  const { data: household } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}",
    { params },
  );
  const { data: realm } = api.useQuery("get", "/realms/{realm_id}", {
    params: { path: { realm_id: realmId } },
  });

  return invitationScope({
    list: api.queryOptions("get", "/realms/{realm_id}/households/{household_id}/invitations", {
      params,
    }),
    issue: async () =>
      unwrap(
        await fetchClient.POST("/realms/{realm_id}/households/{household_id}/invitations", {
          params,
        }),
      ),
    revoke: async (invitationId) => {
      noContent(
        await fetchClient.DELETE(
          "/realms/{realm_id}/households/{household_id}/invitations/{invitation_id}",
          { params: { path: { ...params.path, invitation_id: invitationId } } },
        ),
      );
    },
    text: {
      title: t("invitations.title"),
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
        title: t("invitations.inviteDialog.title", { household: household.name }),
        description: [
          t("invitations.inviteDialog.description"),
          ...(realm === undefined
            ? []
            : [t("invitations.inviteDialog.admitted", { realm: realm.name })]),
        ].join(" "),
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
