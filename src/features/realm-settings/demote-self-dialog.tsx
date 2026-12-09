import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isOperatorRequired } from "../../api/problem";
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

/**
 * Asks before you remove yourself as an Operator (realms spec, "Realm
 * settings: Admissions"), warning you'll lose Realm settings; then reads your
 * Realms again and goes to the Realm. A refusal (`last-operator`, should a
 * fellow Operator have gone meanwhile) is the dialog's alert.
 */
export function DemoteSelfDialog({
  realmName,
  userId,
  open,
  onOpenChange,
}: {
  realmName: string;
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const infoToast = useInfoToast();
  const demote = api.useMutation("delete", "/realms/{realm_id}/operators/{user_id}");

  const confirm = () => {
    demote
      .mutateAsync({ params: { path: { realm_id: realmId, user_id: userId } } })
      .then(async () => {
        // Not the Admissions list nor the Realm Notifications: read again,
        // they would now be refused (no `pollRealmNotificationsSoon` here).
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["get", "/realms"] }),
          queryClient.invalidateQueries({
            queryKey: ["get", "/realms/{realm_id}", { params: { path: { realm_id: realmId } } }],
          }),
        ]);
        onOpenChange(false);
        infoToast(t("admissions.demoteSelf.done", { realm: realmName }));
        await navigate({ to: "/realms/$realmId", params: { realmId } });
      })
      .catch(() => undefined);
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          demote.reset();
        }
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("admissions.demoteSelf.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("admissions.demoteSelf.body", { realm: realmName })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {demote.isError && !isOperatorRequired(demote.error) && <FormAlert error={demote.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("admissions.demoteSelf.cancel")}</AlertDialogCancel>
          <Button variant="destructive" disabled={demote.isPending} onClick={confirm}>
            {demote.isPending
              ? t("admissions.demoteSelf.removing")
              : t("admissions.demoteSelf.confirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
