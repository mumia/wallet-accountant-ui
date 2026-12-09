// What can be done to an Occurrence (spec, "The Occurrences tab": Actions),
// shared by the Occurrences tab and a Scheduled transaction's page: Confirm,
// Pick a Transaction, Skip, and their undoing, Unmatch and Unskip. No
// confirmation: each says what it did in a toast with Undo.
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { noContent, unwrap } from "../../api/unwrap";
import { errorText } from "../../components/error-text";
import { FormAlert } from "../../components/form-alert";
import { useErrorToast, useInfoToast } from "../../components/toaster";
import { Alert, AlertDescription, AlertTitle } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import { formatSignedMoney } from "../../lib/money";
import { monthTransactionsQuery, transactionsKey } from "../../lib/account-transactions";
import { occurrenceProblemText, pickCandidates, windowMonths } from "./scheduled-detail-model";
import { refreshAfterScheduledWrite, type Occurrence } from "./scheduled-query";
import { useRealmId } from "../../lib/realm-id";

type Transaction = components["schemas"]["Transaction"];

type Write = "match" | "unmatch" | "skip" | "unskip";

interface WriteInput {
  occurrence: Occurrence;
  write: Write;
  /** The Transaction to Match to. */
  transactionId?: string;
}

const occurrencePath =
  "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}/occurrences/{date}";

/** The Occurrence's state, in words: never by colour alone. */
export function StateBadge({ state }: { state: Occurrence["state"] }) {
  const { t } = useTranslation("scheduled");
  const tone =
    state === "OVERDUE"
      ? "border-destructive/50 text-destructive"
      : state === "DUE"
        ? "border-foreground/40 text-foreground"
        : "text-muted-foreground";
  return (
    <span className={`rounded-md border px-1.5 text-xs whitespace-nowrap ${tone}`}>
      {t(`occurrences.states.${state}`, { defaultValue: state })}
    </span>
  );
}

/**
 * "Suggested: 2 Mar · -€850.00 · TRF LISBON LETTINGS MAR · Lisbon Lettings ·
 * Housing": the Transaction suggested as its Match, "Transfer" in place of the
 * Category for a Transfer leg.
 */
export function SuggestionLine({ suggestion }: { suggestion: Transaction }) {
  const { t } = useTranslation("scheduled");
  const currentYear = Number(todayUtc().slice(0, 4));
  const parts = [
    formatDateShort(suggestion.transaction_date as IsoDate, currentYear),
    formatSignedMoney(suggestion.amount),
    suggestion.description,
    ...(suggestion.party === undefined ? [] : [suggestion.party]),
    suggestion.counterpart_account_id === undefined
      ? suggestion.category_name
      : t("occurrences.transfer"),
  ];
  return (
    <span className="text-sm">{t("occurrences.suggested", { parts: parts.join(" · ") })}</span>
  );
}

/**
 * The Occurrence writes, each read back everywhere it shows (spec, "After any
 * Occurrence write") and said in a toast with Undo. A refusal comes back to
 * `onProblem` in the UI's words; anything else is an error toast.
 */
export function useOccurrenceWrites(
  householdId: string,
  onProblem?: (occurrence: Occurrence, message: string) => void,
) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { t: tCommon } = useTranslation();
  const { fetchClient } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const errorToast = useErrorToast();
  const currentYear = Number(todayUtc().slice(0, 4));

  const mutation = useMutation({
    mutationFn: async ({ occurrence, write, transactionId }: WriteInput) => {
      const params = {
        path: {
          realm_id: realmId,
          household_id: householdId,
          scheduled_transaction_id: occurrence.scheduled_transaction_id,
          date: occurrence.date,
        },
      };
      switch (write) {
        case "match":
          unwrap(
            await fetchClient.PUT(`${occurrencePath}/match`, {
              params,
              body: { transaction_id: transactionId ?? "" },
            }),
          );
          return;
        case "unmatch":
          noContent(await fetchClient.DELETE(`${occurrencePath}/match`, { params }));
          return;
        case "skip":
          unwrap(await fetchClient.PUT(`${occurrencePath}/skip`, { params }));
          return;
        case "unskip":
          noContent(await fetchClient.DELETE(`${occurrencePath}/skip`, { params }));
          return;
      }
    },
    onSettled: (_data, _error, { occurrence }) =>
      Promise.all([
        refreshAfterScheduledWrite(queryClient, householdId),
        // The Match badge on its Transactions.
        queryClient.invalidateQueries({
          queryKey: transactionsKey(realmId, householdId, occurrence.account_id),
        }),
        ...(occurrence.counterpart_account_id === undefined
          ? []
          : [
              queryClient.invalidateQueries({
                queryKey: transactionsKey(realmId, householdId, occurrence.counterpart_account_id),
              }),
            ]),
      ]),
  });

  const run = (
    input: WriteInput,
    handlers: { onProblem?: (message: string) => void; onSuccess?: () => void } = {},
  ) => {
    const { occurrence, write } = input;
    const facts = {
      name: occurrence.name,
      date: formatDateShort(occurrence.date as IsoDate, currentYear),
    };
    mutation.mutate(input, {
      onSuccess: () => {
        handlers.onSuccess?.();
        const undo: WriteInput | undefined =
          write === "match"
            ? { occurrence, write: "unmatch" }
            : write === "skip"
              ? { occurrence, write: "unskip" }
              : write === "unskip"
                ? { occurrence, write: "skip" }
                : occurrence.transaction_id === undefined
                  ? undefined
                  : { occurrence, write: "match", transactionId: occurrence.transaction_id };
        infoToast(
          t(`occurrences.done.${write}`, facts),
          undo === undefined
            ? undefined
            : {
                label: t("occurrences.undo"),
                onClick: () => {
                  run(undo);
                },
              },
        );
      },
      onError: (error) => {
        const message = occurrenceProblemText(error, t);
        if (message !== undefined) {
          if (handlers.onProblem !== undefined) {
            handlers.onProblem(message);
          } else if (onProblem !== undefined) {
            onProblem(occurrence, message);
          } else {
            errorToast(t("occurrences.failed", facts), message);
          }
          return;
        }
        const { title, detail } = errorText(error, tCommon);
        errorToast(
          t("occurrences.failed", facts),
          detail === undefined ? title : `${title}: ${detail}`,
        );
      },
    });
  };

  return {
    run,
    /** The Occurrence being written, if any, to disable its row's buttons. */
    pending: mutation.isPending ? mutation.variables : undefined,
  };
}

/**
 * Pick a Transaction (spec, "The Occurrences tab"): the Account's
 * Transactions dated within the window of the Occurrence, read from the
 * Booking months covering it and the month after, those that look like they
 * fit first with a Fits badge. The server decides: a refusal shows here.
 */
export function PickTransactionDialog({
  householdId,
  occurrence,
  windowDays,
  categoryId,
  accountName,
  onClose,
}: {
  householdId: string;
  /** The Occurrence to pick for; none closes the dialog. */
  occurrence: Occurrence | undefined;
  windowDays: number;
  /** The Category its term expects, for ordering. */
  categoryId: string | undefined;
  accountName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation("scheduled");
  // The last one picked for stays shown while the dialog closes.
  const [shown, setShown] = useState(occurrence);
  const [problem, setProblem] = useState<string>();
  if (occurrence !== undefined && occurrence !== shown) {
    setShown(occurrence);
    setProblem(undefined);
  }
  const currentYear = Number(todayUtc().slice(0, 4));
  const date = shown === undefined ? "" : formatDateShort(shown.date as IsoDate, currentYear);
  const writes = useOccurrenceWrites(householdId);

  return (
    <Dialog
      open={occurrence !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("pick.title", { name: shown?.name ?? "", date })}</DialogTitle>
          <DialogDescription>
            {t("pick.description", { account: accountName, count: windowDays, date })}
          </DialogDescription>
        </DialogHeader>
        {problem !== undefined && (
          <Alert variant="destructive">
            <AlertTitle>{t("pick.refused")}</AlertTitle>
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        )}
        {shown !== undefined && (
          <Candidates
            householdId={householdId}
            occurrence={shown}
            windowDays={windowDays}
            categoryId={categoryId}
            accountName={accountName}
            pending={writes.pending !== undefined}
            onPick={(transactionId) => {
              setProblem(undefined);
              writes.run(
                { occurrence: shown, write: "match", transactionId },
                { onProblem: setProblem, onSuccess: onClose },
              );
            }}
          />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t("pick.cancel")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Candidates({
  householdId,
  occurrence,
  windowDays,
  categoryId,
  accountName,
  pending,
  onPick,
}: {
  householdId: string;
  occurrence: Occurrence;
  windowDays: number;
  categoryId: string | undefined;
  accountName: string;
  pending: boolean;
  onPick: (transactionId: string) => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { fetchClient } = useApi();
  const currentYear = Number(todayUtc().slice(0, 4));
  const months = useQueries({
    queries: windowMonths(occurrence.date, windowDays).map((month) =>
      monthTransactionsQuery(fetchClient, realmId, householdId, occurrence.account_id, month),
    ),
  });
  const failed = months.find((month) => month.isError);
  if (failed !== undefined) {
    return <FormAlert error={failed.error} />;
  }
  if (months.some((month) => month.data === undefined)) {
    return <p className="text-sm text-muted-foreground">{t("pick.loading")}</p>;
  }
  const candidates = pickCandidates(
    months.flatMap((month) => month.data ?? []),
    occurrence,
    windowDays,
    categoryId,
  );
  const date = formatDateShort(occurrence.date as IsoDate, currentYear);
  if (candidates.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("pick.empty", { account: accountName, count: windowDays, date })}
      </p>
    );
  }
  return (
    <div className="max-h-96 overflow-auto">
      <Table aria-label={t("pick.label")}>
        <TableHeader>
          <TableRow>
            <TableHead>{t("pick.columns.date")}</TableHead>
            <TableHead>{t("pick.columns.description")}</TableHead>
            <TableHead className="text-right">{t("pick.columns.amount")}</TableHead>
            <TableHead>
              <span className="sr-only">{t("pick.columns.action")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {candidates.map(({ transaction, fits }) => (
            <TableRow key={transaction.transaction_id}>
              <TableCell>
                {formatDateShort(transaction.transaction_date as IsoDate, currentYear)}
              </TableCell>
              <TableCell className="whitespace-normal">
                <span className="inline-flex flex-wrap items-center gap-2">
                  {transaction.description}
                  {fits && (
                    <span className="rounded-md border px-1.5 text-xs text-muted-foreground">
                      {t("pick.fits")}
                    </span>
                  )}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {transaction.category_name}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatSignedMoney(transaction.amount)}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  size="sm"
                  variant={fits ? "default" : "outline"}
                  disabled={pending}
                  aria-label={t("pick.matchRow", {
                    description: transaction.description,
                    date: formatDateShort(transaction.transaction_date as IsoDate, currentYear),
                  })}
                  onClick={() => {
                    onPick(transaction.transaction_id);
                  }}
                >
                  {t("pick.match")}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
