import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isProblem } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { errorText } from "../../components/error-text";
import { refreshAfterRuleApplication } from "../../components/rules";
import { useErrorToast, useInfoToast } from "../../components/toaster";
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

type RuleApplicationUndo = components["schemas"]["RuleApplicationUndo"];

const undoneType = "/problems/rule-application-undone";

/**
 * Undoes a Rule application (rules-and-suggestions spec, "Applications and
 * Undo") and says how it went in a toast: "Restored 11, left 1 as they
 * are.", with See why (its items) when it left some. Already undone (409),
 * it says so. Either way every read of the Household is refreshed, so Undo
 * goes wherever the application is shown as undone. It uses no mutation
 * hook, so it still runs from a toast whose page has gone.
 */
export function useUndoRuleApplication(
  householdId: string,
): (applicationId: string) => Promise<void> {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const { t: tCommon } = useTranslation();
  const { fetchClient } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const infoToast = useInfoToast();
  const errorToast = useErrorToast();

  return async (applicationId) => {
    let undone: RuleApplicationUndo | undefined;
    let failure: unknown;
    try {
      const { data, error } = await fetchClient.POST(
        "/realms/{realm_id}/households/{household_id}/rule-applications/{rule_application_id}/undo",
        {
          params: {
            path: {
              realm_id: realmId,
              household_id: householdId,
              rule_application_id: applicationId,
            },
          },
        },
      );
      undone = data;
      failure = error;
    } catch (error) {
      failure = error;
    }
    await refreshAfterRuleApplication(queryClient, householdId);

    if (undone !== undefined) {
      infoToast(
        t("applications.undone", { restored: undone.restored, skipped: undone.skipped }),
        undone.skipped > 0
          ? {
              label: t("applications.seeWhy"),
              onClick: () => {
                void navigate({
                  to: "/realms/$realmId/households/$householdId/rules/applications/$ruleApplicationId",
                  params: { realmId, householdId, ruleApplicationId: applicationId },
                });
              },
            }
          : undefined,
      );
      return;
    }
    if (isProblem(failure) && failure.type === undoneType) {
      errorToast(t("applications.alreadyUndone"));
      return;
    }
    const { title, detail } = errorText(failure, tCommon);
    errorToast(t("applications.undoFailed"), detail === undefined ? title : `${title}: ${detail}`);
  };
}

/**
 * Asks before undoing a Rule application, saying Transactions changed since
 * keep their Category, then undoes it with `useUndoRuleApplication`.
 */
export function UndoRuleApplicationDialog({
  householdId,
  applicationId,
  onClose,
}: {
  householdId: string;
  /** The Rule application to undo; none closes the dialog. */
  applicationId: string | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation("rules");
  const undo = useUndoRuleApplication(householdId);
  const [undoing, setUndoing] = useState(false);

  return (
    <AlertDialog
      open={applicationId !== undefined}
      onOpenChange={(open) => {
        if (!open && !undoing) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("applications.undoDialog.title")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("applications.undoDialog.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={undoing}>
            {t("applications.undoDialog.cancel")}
          </AlertDialogCancel>
          <Button
            disabled={undoing || applicationId === undefined}
            onClick={() => {
              if (applicationId === undefined) {
                return;
              }
              setUndoing(true);
              void undo(applicationId).finally(() => {
                setUndoing(false);
                onClose();
              });
            }}
          >
            {undoing ? t("applications.undoDialog.undoing") : t("applications.undoDialog.confirm")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
