import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isProblem } from "../../api/problem";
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
import { formatMoney } from "../../lib/money";
import {
  suggestionsParams,
  suggestionsPath,
  useAcceptTransfer,
  type ImportedTransaction,
  type TransferChoice,
} from "./to-review-query";

/**
 * The last radio: Match nothing. For a cash Account that records a new cash
 * leg; for a bank or card Account it Accepts the row alone, In transit.
 */
const matchNothing = "match-nothing";

/** Another Accept took the leg first (backend spec, "Accept as Transfer"). */
const isLegTaken = (error: unknown) =>
  isProblem(error) &&
  error.type === "/problems/invalid-transfer" &&
  (error as { reason?: unknown }).reason === "NOT_A_MATCHING_LEG";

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
  onAccepted: (row: ImportedTransaction, inTransitTo?: string) => void;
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

function Suggestions({
  householdId,
  accountId,
  suggesting: { row, counterpart },
  onAccepted,
}: {
  householdId: string;
  accountId: string;
  suggesting: Suggesting;
  onAccepted: (row: ImportedTransaction, inTransitTo?: string) => void;
}) {
  const { t } = useTranslation("toReview");
  const { api } = useApi();
  const titleId = useId();
  const accept = useAcceptTransfer(householdId, accountId);
  // The tab fetched them before opening the dialog: this reads the cache.
  const suggestions = api.useQuery(
    "get",
    suggestionsPath,
    suggestionsParams(householdId, row.imported_transaction_id, counterpart.account_id),
  );
  const legs = suggestions.data?.legs ?? [];
  const [choice, setChoice] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [waiting, setWaiting] = useState(false);

  // The closest leg is picked until the member picks; one gone since falls back to it.
  const picked =
    choice !== undefined &&
    (choice === matchNothing || legs.some(({ transaction_id }) => transaction_id === choice))
      ? choice
      : (legs[0]?.transaction_id ?? matchNothing);
  const cash = isCash(counterpart);

  const confirm = async () => {
    setWaiting(true);
    setError(undefined);
    try {
      await accept(row, counterpart.account_id, picked === matchNothing ? undefined : picked);
      onAccepted(row, picked === matchNothing && !cash ? counterpart.name : undefined);
    } catch (caught) {
      setError(caught);
      if (isLegTaken(caught)) {
        setChoice(undefined);
        await suggestions.refetch();
      }
    } finally {
      setWaiting(false);
    }
  };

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
          <Label
            key={leg.transaction_id}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal"
          >
            <RadioGroupItem value={leg.transaction_id} />
            <span className="grid gap-0.5">
              <span>{leg.description}</span>
              <span className="text-sm text-muted-foreground">
                {mediumDate(leg.transaction_date)} · {formatMoney(leg.amount)}
              </span>
            </span>
          </Label>
        ))}
        <Label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal">
          <RadioGroupItem value={matchNothing} />
          {t(cash ? "suggestions.recordNow" : "suggestions.acceptAlone", {
            account: counterpart.name,
          })}
        </Label>
      </RadioGroup>
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>{t("suggestions.cancel")}</DialogClose>
        <Button disabled={waiting || suggestions.isFetching} onClick={() => void confirm()}>
          {t("suggestions.accept")}
        </Button>
      </DialogFooter>
    </>
  );
}
