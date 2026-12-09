import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleAlertIcon, LockIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isProblem } from "../../api/problem";
import { errorText } from "../../components/error-text";
import { FormAlert } from "../../components/form-alert";
import { mediumDate, rowLabel } from "../../components/row-label";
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
import { Label } from "../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../components/ui/radio-group";
import { inTransitLegsQuery } from "../../lib/account-transactions";
import { formatMonth, monthOf } from "../../lib/month";
import { absoluteForDisplay, formatMoney } from "../../lib/money";
import { matchCandidates } from "../../lib/transfers";
import { useMatch, type AccountTransaction } from "./transactions-query";
import { useRealmId } from "../../lib/realm-id";

/** The leg a refused Match names as no longer In transit, if that is why. */
function notInTransit(error: unknown): string | undefined {
  if (!isProblem(error) || error.type !== "/problems/invalid-transfer") {
    return undefined;
  }
  const { reason, transaction_id: transactionId } = error as {
    reason?: unknown;
    transaction_id?: unknown;
  };
  return reason === "LEG_NOT_IN_TRANSIT" && typeof transactionId === "string"
    ? transactionId
    : undefined;
}

/**
 * Matches an In transit leg to its Counterpart's (standalone-match spec, "The
 * Match… dialog"), in any month: the Counterpart's In transit legs that the
 * backend would Match to it, from every month, closest Booking date first, as
 * a radio group with the closest picked. Matching always takes a click on
 * Match. With none, it says so and links to the Counterpart's legs In
 * transit, across all months. A picked leg Matched or reversed elsewhere meanwhile keeps the
 * dialog open to pick another; this leg taken elsewhere closes it.
 */
export function MatchDialog({
  householdId,
  accountId,
  leg,
  onClose,
}: {
  householdId: string;
  accountId: string;
  /** The In transit leg to Match; none closes the dialog. */
  leg: AccountTransaction | undefined;
  onClose: () => void;
}) {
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
        {leg !== undefined && (
          <Candidates
            // Another leg starts the choice and the alert over.
            key={leg.transaction_id}
            householdId={householdId}
            accountId={accountId}
            leg={leg}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Candidates({
  householdId,
  accountId,
  leg,
  onClose,
}: {
  householdId: string;
  accountId: string;
  leg: AccountTransaction;
  onClose: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("transactions");
  const { t: tCommon } = useTranslation();
  const { api, fetchClient } = useApi();
  const titleId = useId();
  const toast = useInfoToast();
  const errorToast = useErrorToast();
  const match = useMatch(householdId, accountId);
  const counterpartId = leg.counterpart_account_id ?? "";
  const accounts = api.useQuery("get", "/realms/{realm_id}/households/{household_id}/accounts", {
    params: { path: { realm_id: realmId, household_id: householdId } },
  }).data?.items;
  const account = accounts?.find(({ account_id }) => account_id === accountId);
  const counterpart = accounts?.find(({ account_id }) => account_id === counterpartId);
  const legs = useQuery(inTransitLegsQuery(fetchClient, realmId, householdId, counterpartId));
  const candidates = matchCandidates(leg, accountId, legs.data ?? []);
  const [choice, setChoice] = useState<string>();
  const [pickAnother, setPickAnother] = useState(false);

  // The closest is picked until the member picks; one gone since falls back to it.
  const picked =
    candidates.find(({ transaction_id }) => transaction_id === choice) ?? candidates[0];
  const counterpartName = counterpart?.name ?? leg.category_name;

  const confirm = (other: AccountTransaction) => {
    setPickAnother(false);
    // Awaited, not a mutate callback: the refetched list can unmount this
    // dialog (an In transit only filter left empty) before a callback would run.
    void match
      .mutateAsync({ leg, other })
      .then(() => {
        onClose();
        toast(t("match.done", { account: counterpartName, date: mediumDate(other.booking_date) }));
      })
      .catch((error: unknown) => {
        const taken = notInTransit(error);
        if (taken === other.transaction_id) {
          // The candidates are read again by the mutation; pick the closest left.
          setChoice(undefined);
          setPickAnother(true);
          return;
        }
        onClose();
        if (taken === leg.transaction_id) {
          errorToast(t("match.thisTaken"));
          return;
        }
        const { title, detail } = errorText(error, tCommon);
        errorToast(
          t("match.failed", { row: rowLabel(leg) }),
          detail === undefined ? title : `${title}: ${detail}`,
        );
      });
  };

  const choiceClass =
    "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal";

  return (
    <>
      <DialogHeader>
        <DialogTitle id={titleId}>{t("match.title", { account: counterpartName })}</DialogTitle>
        <DialogDescription>{rowLabel(leg)}</DialogDescription>
      </DialogHeader>
      {pickAnother && (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertTitle>{t("match.pickedTaken")}</AlertTitle>
        </Alert>
      )}
      {legs.isError ? (
        <FormAlert error={legs.error} />
      ) : legs.data === undefined ? (
        <p className="text-sm text-muted-foreground">
          {t("match.loading", { account: counterpartName })}
        </p>
      ) : candidates.length === 0 ? (
        <p className="text-sm">
          {t("match.empty", {
            counterpart: counterpartName,
            amount: formatMoney(absoluteForDisplay(leg.amount)),
            account: account?.name ?? "",
          })}{" "}
          <Link
            to="/realms/$realmId/households/$householdId/accounts/$accountId/transactions"
            params={{ realmId, householdId, accountId: counterpartId }}
            // Its legs In transit from every month: the one missing may be in any.
            search={{ booking_month: "all", in_transit: true }}
            className="font-medium underline underline-offset-4"
            onClick={onClose}
          >
            {t("match.emptyLink", { counterpart: counterpartName })}
          </Link>
        </p>
      ) : (
        <RadioGroup
          aria-labelledby={titleId}
          value={picked?.transaction_id}
          onValueChange={(next: string) => {
            setChoice(next);
          }}
        >
          {candidates.map((other) => {
            const month = monthOf(other.booking_date);
            const closed = counterpart !== undefined && month < counterpart.open_month;
            return (
              <Label key={other.transaction_id} className={choiceClass}>
                <RadioGroupItem
                  value={other.transaction_id}
                  aria-label={
                    closed ? t("match.closedOption", { row: rowLabel(other) }) : rowLabel(other)
                  }
                />
                <span className="grid gap-0.5">
                  <span>{other.description}</span>
                  <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    {closed && (
                      <span title={t("closed", { month: formatMonth(month) })}>
                        <LockIcon aria-hidden="true" className="size-3.5" />
                      </span>
                    )}
                    {mediumDate(other.booking_date)} · {formatMoney(other.amount)}
                  </span>
                </span>
              </Label>
            );
          })}
        </RadioGroup>
      )}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{t("match.cancel")}</DialogClose>
        {candidates.length > 0 && picked !== undefined && (
          <Button
            disabled={match.isPending || legs.isFetching}
            onClick={() => {
              confirm(picked);
            }}
          >
            {match.isPending ? t("match.matching") : t("match.confirm")}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}
