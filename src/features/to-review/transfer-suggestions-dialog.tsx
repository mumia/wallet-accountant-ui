import { useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isProblem, type Problem } from "../../api/problem";
import { FormAlert } from "../../components/form-alert";
import { mediumDate, rowLabel } from "../../components/row-label";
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
import { isCash } from "../../lib/account-query";
import { formatMonth, type Month } from "../../lib/month";
import { formatMoney } from "../../lib/money";
import { waitsForMonth } from "../../lib/transfers";
import {
  suggestionsParams,
  suggestionsPath,
  useAcceptTransfer,
  type AcceptNote,
  type ImportedTransaction,
  type TransferChoice,
  type TransferMatch,
} from "./to-review-query";
import { useRealmId } from "../../lib/realm-id";

/**
 * The last radio: Match nothing. For a cash Account that records a new cash
 * leg; for a bank or card Account it Accepts the row alone, In transit.
 */
const matchNothing = "match-nothing";

/**
 * Another Accept (or a Discard) took the leg or the row first
 * (statement-transfers spec, "Accept both").
 */
const isTakenFirst = (error: unknown) =>
  isProblem(error) &&
  error.type === "/problems/invalid-transfer" &&
  ["NOT_A_MATCHING_LEG", "NOT_A_MATCHING_ROW"].includes(
    String((error as { reason?: unknown }).reason),
  );

/** The paired row's month isn't open, or is closed: the Accounts list was stale. */
const isMonthRefusal = (error: unknown) =>
  isProblem(error) &&
  (error.type === "/problems/month-not-open-yet" || error.type === "/problems/month-closed");

/**
 * A month refusal about the counterpart, reworded to name it ("Card's
 * February 2026 isn't open yet"), since the problem's own copy doesn't say
 * whose month it is. Any other error is returned as it is.
 */
function namingTheAccount(
  error: unknown,
  counterpart: TransferChoice,
  t: TFunction<"toReview">,
): unknown {
  if (!isMonthRefusal(error)) {
    return error;
  }
  const problem = error as Problem & { booking_month?: string; account_id?: string };
  if (problem.account_id !== counterpart.account_id || problem.booking_month === undefined) {
    return error;
  }
  const month = formatMonth(problem.booking_month as Month);
  return {
    ...problem,
    title: t(
      problem.type === "/problems/month-closed"
        ? "suggestions.monthClosed"
        : "suggestions.monthNotOpenYet",
      { account: counterpart.name, month },
    ),
    detail: t("suggestions.acceptAloneInstead"),
  };
}

export interface Suggesting {
  row: ImportedTransaction;
  counterpart: TransferChoice;
}

/**
 * "Is this already in {Account}?" (statement-transfers spec, "Accept as
 * Transfer to a bank or card Account"): the counterpart's In transit legs
 * that could be the row's other side, closest first, as a radio group. The
 * last choice Matches nothing: "No, record it in Wallet now" for a cash
 * Account, "Accept alone" for a bank or card Account, whose leg then waits
 * In transit. Confirming Accepts the row as a Transfer, Matching the leg
 * picked; `onAccepted` gets the bank or card Account's name when the row was
 * Accepted alone. A leg another Accept took first shows the problem as the
 * dialog's alert, and the suggestions are read again.
 */
export function TransferSuggestionsDialog({
  householdId,
  accountId,
  suggesting,
  onClose,
  onAccepted,
}: {
  householdId: string;
  accountId: string;
  suggesting: Suggesting | undefined;
  onClose: () => void;
  onAccepted: (row: ImportedTransaction, note?: AcceptNote) => void;
}) {
  return (
    <Dialog
      open={suggesting !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent>
        {suggesting !== undefined && (
          <Suggestions
            // A new row starts the choice and the alert over.
            key={`${suggesting.row.imported_transaction_id}-${suggesting.counterpart.account_id}`}
            householdId={householdId}
            accountId={accountId}
            suggesting={suggesting}
            onAccepted={onAccepted}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A choice's radio value: a leg or a row, each by its ID, or Match nothing. */
const legValue = (id: string) => `leg:${id}`;
const rowValue = (id: string) => `row:${id}`;

function Suggestions({
  householdId,
  accountId,
  suggesting: { row, counterpart },
  onAccepted,
}: {
  householdId: string;
  accountId: string;
  suggesting: Suggesting;
  onAccepted: (row: ImportedTransaction, note?: AcceptNote) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("toReview");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const titleId = useId();
  const reasonId = useId();
  const accept = useAcceptTransfer(householdId, accountId);
  // The tab fetched them before opening the dialog: this reads the cache.
  const suggestions = api.useQuery(
    "get",
    suggestionsPath,
    suggestionsParams(realmId, householdId, row.imported_transaction_id, counterpart.account_id),
  );
  const legs = suggestions.data?.legs ?? [];
  // A row booked after the counterpart's Open month can't be paired yet.
  const rows = (suggestions.data?.imported_transactions ?? []).map((other) => ({
    other,
    waitsFor: waitsForMonth(other, counterpart),
  }));
  const [choice, setChoice] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [waiting, setWaiting] = useState(false);

  // The closest leg, else the closest row that can be paired, is picked until
  // the member picks; one gone since falls back to it.
  const choosable = [
    ...legs.map(({ transaction_id }) => legValue(transaction_id)),
    ...rows
      .filter(({ waitsFor }) => waitsFor === undefined)
      .map(({ other }) => rowValue(other.imported_transaction_id)),
  ];
  const picked =
    choice !== undefined && (choice === matchNothing || choosable.includes(choice))
      ? choice
      : (choosable[0] ?? matchNothing);
  const pickedRow = rows.find(
    ({ other }) => rowValue(other.imported_transaction_id) === picked,
  )?.other;
  const cash = isCash(counterpart);

  const confirm = async () => {
    setWaiting(true);
    setError(undefined);
    const match: TransferMatch | undefined =
      picked === matchNothing
        ? undefined
        : pickedRow !== undefined
          ? { row: pickedRow.imported_transaction_id }
          : { leg: picked.slice("leg:".length) };
    try {
      await accept(row, counterpart.account_id, match);
      onAccepted(
        row,
        pickedRow !== undefined
          ? { pairedWith: { account: counterpart.name, description: pickedRow.description } }
          : picked === matchNothing && !cash
            ? { inTransitTo: counterpart.name }
            : undefined,
      );
    } catch (caught) {
      setError(namingTheAccount(caught, counterpart, t));
      if (isTakenFirst(caught) || isMonthRefusal(caught)) {
        setChoice(undefined);
        // A month refusal means the Accounts list's Open month was stale.
        await Promise.all([
          suggestions.refetch(),
          queryClient.invalidateQueries({
            queryKey: [
              "get",
              "/realms/{realm_id}/households/{household_id}/accounts",
              { params: { path: { realm_id: realmId, household_id: householdId } } },
            ],
          }),
        ]);
      }
    } finally {
      setWaiting(false);
    }
  };

  const choiceClass =
    "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal";

  return (
    <>
      <DialogHeader>
        <DialogTitle id={titleId}>
          {t("suggestions.title", { account: counterpart.name })}
        </DialogTitle>
        <DialogDescription>
          {t(cash ? "suggestions.description" : "suggestions.descriptionStatement", {
            row: rowLabel(row),
            account: counterpart.name,
          })}
        </DialogDescription>
      </DialogHeader>
      {error !== undefined && <FormAlert error={error} />}
      <RadioGroup
        aria-labelledby={titleId}
        value={picked}
        onValueChange={(next: string) => {
          setChoice(next);
        }}
      >
        {legs.map((leg) => (
          <Label key={leg.transaction_id} className={choiceClass}>
            <RadioGroupItem value={legValue(leg.transaction_id)} />
            <span className="grid gap-0.5">
              <span>{leg.description}</span>
              <span className="text-sm text-muted-foreground">
                {mediumDate(leg.transaction_date)} · {formatMoney(leg.amount)}
              </span>
            </span>
          </Label>
        ))}
        {rows.length > 0 && (
          <p className="pt-1 text-sm font-medium text-muted-foreground">
            {t("suggestions.pendingIn", { account: counterpart.name })}
          </p>
        )}
        {rows.map(({ other, waitsFor }) => {
          const id = `${reasonId}-${other.imported_transaction_id}`;
          return (
            <Label
              key={other.imported_transaction_id}
              className={
                waitsFor === undefined
                  ? choiceClass
                  : `${choiceClass} cursor-not-allowed opacity-70`
              }
            >
              <RadioGroupItem
                value={rowValue(other.imported_transaction_id)}
                disabled={waitsFor !== undefined}
                {...(waitsFor === undefined ? {} : { "aria-describedby": id })}
              />
              <span className="grid gap-0.5">
                <span>{other.description}</span>
                <span className="text-sm text-muted-foreground">
                  {mediumDate(other.transaction_date)} · {formatMoney(other.amount)}
                </span>
                {waitsFor !== undefined && (
                  <span id={id} className="text-sm">
                    {t("suggestions.notOpenYet", {
                      account: counterpart.name,
                      month: formatMonth(waitsFor),
                    })}
                  </span>
                )}
              </span>
            </Label>
          );
        })}
        <Label className={choiceClass}>
          <RadioGroupItem value={matchNothing} />
          {t(cash ? "suggestions.recordNow" : "suggestions.acceptAlone", {
            account: counterpart.name,
          })}
        </Label>
      </RadioGroup>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{t("suggestions.cancel")}</DialogClose>
        <Button disabled={waiting || suggestions.isFetching} onClick={() => void confirm()}>
          {t(pickedRow === undefined ? "suggestions.accept" : "suggestions.acceptBoth")}
        </Button>
      </DialogFooter>
    </>
  );
}
