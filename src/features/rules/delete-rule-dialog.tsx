import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorStatus } from "../../api/problem";
import { errorText } from "../../components/error-text";
import { FormAlert } from "../../components/form-alert";
import { refreshAfterRuleWrite, type Rule } from "../../components/rules";
import { useErrorToast } from "../../components/toaster";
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
 * Asks before deleting a Rule, saying past Transactions keep their
 * Categories. A refusal shows in the dialog, except 404: the Rule was deleted
 * since the list loaded, so the dialog closes, a toast says so and the list
 * is read again.
 */
export function DeleteRuleDialog({
  householdId,
  rule,
  onClose,
}: {
  householdId: string;
  /** The Rule to delete; none closes the dialog. */
  rule: Rule | undefined;
  onClose: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const { t: tCommon } = useTranslation();
  const { api } = useApi();
  const queryClient = useQueryClient();
  const errorToast = useErrorToast();
  const remove = api.useMutation(
    "delete",
    "/realms/{realm_id}/households/{household_id}/rules/{rule_id}",
  );
  // The last one asked about stays shown while the dialog closes.
  const [shown, setShown] = useState(rule);
  if (rule !== undefined && rule !== shown) {
    setShown(rule);
  }

  const refreshList = () => refreshAfterRuleWrite(queryClient, realmId, householdId);

  const confirm = (item: Rule) => {
    remove.mutate(
      { params: { path: { realm_id: realmId, household_id: householdId, rule_id: item.rule_id } } },
      {
        onSuccess: () => {
          void refreshList();
          onClose();
        },
        onError: (error) => {
          if (errorStatus(error) !== 404) {
            return;
          }
          remove.reset();
          onClose();
          const { title, detail } = errorText(error, tCommon);
          errorToast(t("deleteDialog.gone"), detail === undefined ? title : `${title}: ${detail}`);
          void refreshList();
        },
      },
    );
  };

  return (
    <AlertDialog
      open={rule !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          // The next Rule asked about starts without this one's refusal.
          remove.reset();
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("deleteDialog.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("deleteDialog.description", { name: shown?.name ?? "" })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {remove.isError && errorStatus(remove.error) !== 404 && <FormAlert error={remove.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("deleteDialog.cancel")}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={remove.isPending || shown === undefined}
            onClick={() => {
              if (shown !== undefined) {
                confirm(shown);
              }
            }}
          >
            {remove.isPending ? t("deleteDialog.deleting") : t("deleteDialog.confirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
