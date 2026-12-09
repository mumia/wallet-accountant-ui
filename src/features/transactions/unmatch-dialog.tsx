import { CircleAlertIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { errorStatus, isProblem } from "../../api/problem";
import { errorText } from "../../components/error-text";
import { rowLabel } from "../../components/row-label";
import { useErrorToast, useInfoToast } from "../../components/toaster";
import { Alert, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { unmatchBlock } from "../../lib/transfers";
import { useUnmatch, type AccountTransaction } from "./transactions-query";
import { useRealmId } from "../../lib/realm-id";

/** A 409 `/problems/match-inseparable`: the Match can't be removed. */
const isInseparable = (error: unknown) =>
  isProblem(error) && error.type === "/problems/match-inseparable";

/**
 * Asks before Unmatching a Matched leg from the other leg (standalone-match
 * spec, "Unmatch"): both go back to In transit, nothing reversed. Afterwards a
 * toast says so; a Match removed meanwhile (404) is a toast too. A Match that
 * can't be removed (409, from a race or an old row) keeps the dialog open
 * with the reason the menu gives (`unmatchBlock`).
 */
export function UnmatchDialog({
  householdId,
  accountId,
  leg,
  onClose,
}: {
  householdId: string;
  accountId: string;
  /** The Matched leg to Unmatch; none closes the dialog. */
  leg: AccountTransaction | undefined;
  onClose: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { t: tCommon } = useTranslation();
  const toast = useInfoToast();
  const errorToast = useErrorToast();
  const unmatch = useUnmatch(householdId, accountId);
  const { api } = useApi();
  const accounts = api.useQuery("get", "/realms/{realm_id}/households/{household_id}/accounts", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  }).data?.items;
  const accountOf = (id: string | undefined) =>
    accounts?.find(({ account_id }) => account_id === id);
  // The last one asked about stays shown while the dialog closes; another
  // starts without the alert.
  const [shown, setShown] = useState(leg);
  const [refused, setRefused] = useState(false);
  if (leg !== undefined && leg !== shown) {
    setShown(leg);
    setRefused(false);
  }

  const confirm = (original: AccountTransaction) => {
    // Awaited, not a mutate callback: the refetched list can unmount this
    // table before a callback would run.
    void unmatch
      .mutateAsync(original)
      .then(() => {
        onClose();
        toast(t("unmatch.done"));
      })
      .catch((error: unknown) => {
        if (isInseparable(error)) {
          setRefused(true);
          return;
        }
        onClose();
        if (errorStatus(error) === 404) {
          errorToast(t("unmatch.removed"));
          return;
        }
        const { title, detail } = errorText(error, tCommon);
        errorToast(
          t("unmatch.failed", { row: rowLabel(original) }),
          detail === undefined ? title : `${title}: ${detail}`,
        );
      });
  };

  // The 409's reason, in the menu's words, whatever the row said.
  const reason =
    shown === undefined
      ? undefined
      : unmatchBlock(
          { ...shown, match_inseparable: true },
          accountOf(accountId),
          accountOf(shown.counterpart_account_id),
        );

  return (
    <Dialog
      open={leg !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent>
        {shown !== undefined && (
          <>
            <DialogHeader>
              <DialogTitle>{t("unmatch.title")}</DialogTitle>
              <DialogDescription>{t("unmatch.body")}</DialogDescription>
            </DialogHeader>
            {refused && reason !== undefined && (
              <Alert variant="destructive">
                <CircleAlertIcon aria-hidden="true" />
                <AlertTitle>{t(`unmatch.blocked.${reason}`)}</AlertTitle>
              </Alert>
            )}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{t("unmatch.cancel")}</DialogClose>
              {!refused && (
                <Button
                  disabled={unmatch.isPending}
                  onClick={() => {
                    confirm(shown);
                  }}
                >
                  {unmatch.isPending ? t("unmatch.unmatching") : t("unmatch.confirm")}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
