import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorStatus, isOperatorRequired } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { FormAlert } from "../../components/form-alert";
import { useInfoToast } from "../../components/toaster";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { Button } from "../../components/ui/button";
import { useRealmId } from "../../lib/realm-id";
import { pollRealmNotificationsSoon } from "../../lib/realm-notifications";
import { admissionsQuery } from "./admissions-query";

type Admission = components["schemas"]["Admission"];

/**
 * Asks before revoking an Admission (realms spec, "Realm settings:
 * Admissions"), saying it removes them from every Household of theirs in the
 * Realm. A refusal is the dialog's alert: `last-member` names the Household,
 * and `operator-admission` is the safety net for a row that was out of date.
 * `operator-required` leaves Realm settings instead (`handleApiError`).
 */
export function RevokeAdmissionDialog({
  realmName,
  admission,
  memberName,
  onClose,
}: {
  realmName: string;
  /** The Admission to revoke; none closes the dialog. */
  admission: Admission | undefined;
  /** How the screen names them. */
  memberName: string;
  onClose: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const revoke = api.useMutation("delete", "/realms/{realm_id}/admissions/{user_id}");
  // The last one asked about stays shown while the dialog closes.
  const [shown, setShown] = useState({ admission, memberName });
  if (admission !== undefined && admission !== shown.admission) {
    setShown({ admission, memberName });
  }

  const close = () => {
    // The next one asked about starts without this one's refusal.
    revoke.reset();
    onClose();
  };
  const refetch = () =>
    queryClient.invalidateQueries({ queryKey: admissionsQuery(api, realmId).queryKey });

  const confirm = (userId: string, name: string) => {
    revoke
      .mutateAsync({ params: { path: { realm_id: realmId, user_id: userId } } })
      .then(() => {
        close();
        infoToast(t("admissions.revokeDialog.done", { member: name }));
        void refetch();
        pollRealmNotificationsSoon(queryClient, realmId);
      })
      .catch((error: unknown) => {
        // Gone already, or no longer as the list showed them.
        if (errorStatus(error) === 404 || errorStatus(error) === 409) {
          void refetch();
        }
      });
  };

  return (
    <AlertDialog
      open={admission !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
    >
      <AlertDialogContent>
        {shown.admission !== undefined && (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t("admissions.revokeDialog.title", { member: shown.memberName })}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t("admissions.revokeDialog.body", {
                  member: shown.memberName,
                  realm: realmName,
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            {revoke.isError && !isOperatorRequired(revoke.error) && (
              <FormAlert error={revoke.error} />
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>{t("admissions.revokeDialog.cancel")}</AlertDialogCancel>
              <Button
                variant="destructive"
                disabled={revoke.isPending}
                onClick={() => {
                  if (shown.admission !== undefined) {
                    confirm(shown.admission.user_id, shown.memberName);
                  }
                }}
              >
                {revoke.isPending
                  ? t("admissions.revokeDialog.revoking")
                  : t("admissions.revokeDialog.confirm")}
              </Button>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
