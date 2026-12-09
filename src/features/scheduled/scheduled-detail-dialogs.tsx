// The Scheduled transaction's page dialogs (spec, "The Scheduled
// transaction's page": Actions): Change from a date, Edit name, window and
// end, End, and Delete with its refusal.
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { Controller, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { useApi } from "../../api/context";
import { DateInput } from "../../components/date-input";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { flattenCategories } from "../../lib/categories";
import { formatDate, formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import {
  changeOf,
  changeValues,
  defaultChangeFrom,
  defaultEnd,
  earliestAfterSettled,
  changeProblemField,
  isSettledRefusal,
  sameTerms,
  startDateOf,
  termOn,
  updateOf,
  updateProblemField,
  type EditValues,
} from "./scheduled-detail-model";
import {
  maxName,
  maxWindow,
  scheduledFormSchema,
  wholeNumber,
  type ScheduledFormValues,
} from "./scheduled-form-model";
import {
  refreshAfterScheduledWrite,
  scheduledTransactionQuery,
  type ScheduledTransaction,
} from "./scheduled-query";
import { ErrorLine, PreviewLine, TermFields } from "./scheduled-term-fields";
import { useRealmId } from "../../lib/realm-id";

export type DetailDialog = "change" | "edit" | "end" | "delete";

const path =
  "/realms/{realm_id}/households/{household_id}/scheduled-transactions/{scheduled_transaction_id}";

interface DialogProps {
  householdId: string;
  scheduled: ScheduledTransaction;
  /** The latest Matched or Skipped Occurrence read, if any. */
  settled: string | undefined;
  onDone: () => void;
}

/**
 * The page's dialogs, one open at a time. Each opening starts a new form; the
 * last one stays mounted while it closes, so its text doesn't vanish
 * mid-animation.
 */
export function DetailDialogs({
  householdId,
  scheduled,
  settled,
  dialog,
  onOpen,
  onClose,
}: {
  householdId: string;
  scheduled: ScheduledTransaction;
  settled: string | undefined;
  dialog: DetailDialog | null;
  /** Opens another, as Delete's "End it instead" does. */
  onOpen: (dialog: DetailDialog) => void;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(dialog);
  const [opening, setOpening] = useState(0);
  if (dialog !== null && dialog !== shown) {
    setShown(dialog);
    setOpening(opening + 1);
  }
  const props = { householdId, scheduled, settled, onDone: onClose };
  const onOpenChange = (open: boolean) => {
    if (!open) {
      onClose();
    }
  };

  return (
    <>
      <Dialog open={dialog !== null && dialog !== "delete"} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          {shown === "change" && <ChangeForm key={opening} {...props} />}
          {shown === "edit" && <EditForm key={opening} {...props} />}
          {shown === "end" && <EndForm key={opening} {...props} />}
        </DialogContent>
      </Dialog>
      <AlertDialog open={dialog === "delete"} onOpenChange={onOpenChange}>
        <AlertDialogContent>
          {shown === "delete" && (
            <DeleteForm
              key={opening}
              {...props}
              onEndInstead={() => {
                onOpen("end");
              }}
            />
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** The Account, Categories and currency the term fields need; the route's loader read them. */
function useTermData(householdId: string, accountId: string) {
  const realmId = useRealmId();
  const { api } = useApi();
  const params = { params: { path: { realm_id: realmId, household_id: householdId } } };
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    params,
  );
  const { data: tree } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    params,
  );
  const { data: currencies } = api.useSuspenseQuery("get", "/currencies");
  const categories = useMemo(() => flattenCategories(tree.items), [tree]);
  const account = accounts.items.find(({ account_id }) => account_id === accountId);
  const currency = account?.currency ?? "";
  const decimalPlaces = currencies.items.find(({ code }) => code === currency)?.decimal_places ?? 2;
  return {
    accounts: accounts.items,
    tree: tree.items,
    categories,
    account,
    currency,
    decimalPlaces,
  };
}

/** The keys of the term the Change dialog refills when From changes. */
const termKeys = [
  "direction",
  "target",
  "categoryId",
  "counterpartId",
  "amount",
  "tolerance",
  "party",
  "kind",
  "interval",
  "dayOfMonth",
] as const satisfies readonly (keyof ScheduledFormValues)[];

/**
 * Change from a date: From, then the term fields, filled with the term in
 * force at From and refilled when From changes.
 */
function ChangeForm({ householdId, scheduled, settled, onDone }: DialogProps) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const id = useId();
  const { accounts, tree, categories, account, currency, decimalPlaces } = useTermData(
    householdId,
    scheduled.account_id,
  );
  const currentYear = Number(todayUtc().slice(0, 4));
  const earliest = earliestAfterSettled(scheduled, settled);
  const start = startDateOf(scheduled);
  const short = (date: string) => formatDateShort(date as IsoDate, currentYear);

  const [defaults] = useState(() => {
    const from = defaultChangeFrom(scheduled, settled);
    const term = termOn(scheduled.terms, from);
    return term === undefined ? undefined : changeValues(scheduled, term, from);
  });
  const schema = useMemo(() => scheduledFormSchema(t), [t]);
  const form = useForm<ScheduledFormValues>({
    resolver: zodResolver(schema),
    ...(defaults === undefined ? {} : { defaultValues: defaults }),
  });
  const values = { ...form.getValues(), ...useWatch({ control: form.control }) };
  const { errors } = form.formState;
  const filledFrom = termOn(scheduled.terms, values.startDate || earliest)?.from_date;

  const change = api.useMutation("post", `${path}/changes`);
  const facts = {
    currency,
    account: account?.name ?? "",
    start,
    startText: short(start),
  };
  const shown =
    change.error === null
      ? undefined
      : changeProblemField(change.error, { ...facts, from: values.startDate }, t);
  const unmapped = change.isError && shown === undefined ? change.error : undefined;

  const refill = (from: string) => {
    const term = termOn(scheduled.terms, from);
    if (term === undefined) {
      return;
    }
    const filled = changeValues(scheduled, term, from);
    for (const key of termKeys) {
      form.setValue(key, filled[key]);
    }
    form.clearErrors();
  };

  const submit = (submitted: ScheduledFormValues) => {
    if (submitted.startDate < earliest) {
      form.setError(
        "startDate",
        {
          message:
            settled === undefined
              ? t("detail.problems.beforeStart", { date: short(start) })
              : t("detail.problems.settledFrom"),
        },
        { shouldFocus: true },
      );
      return;
    }
    change.mutate(
      {
        params: {
          path: {
            realm_id: realmId,
            household_id: householdId,
            scheduled_transaction_id: scheduled.scheduled_transaction_id,
          },
        },
        body: changeOf(submitted, currency),
      },
      {
        onSuccess: (changed) => {
          void refreshAfterScheduledWrite(queryClient, householdId);
          infoToast(
            sameTerms(changed.terms, scheduled.terms)
              ? t("detail.change.nothingChanged")
              : t("detail.change.changed", { name: changed.name }),
          );
          onDone();
        },
        onError: (error) => {
          const field = changeProblemField(error, { ...facts, from: submitted.startDate }, t);
          if (field !== undefined) {
            form.setError(field.field, { message: field.message }, { shouldFocus: true });
          }
        },
      },
    );
  };

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        void form.handleSubmit(submit)(event);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("detail.change.title", { name: scheduled.name })}</DialogTitle>
        <DialogDescription>{t("detail.change.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {unmapped !== undefined && <FormAlert error={unmapped} />}
        <Controller
          control={form.control}
          name="startDate"
          render={({ field }) => (
            <Field data-invalid={errors.startDate !== undefined}>
              <FieldLabel htmlFor={`${id}-from`}>{t("detail.change.from")}</FieldLabel>
              <DateInput
                id={`${id}-from`}
                value={field.value === "" ? null : (field.value as IsoDate)}
                onValueChange={(next) => {
                  field.onChange(next ?? "");
                  if (next !== null) {
                    refill(next);
                  }
                }}
                onBlur={field.onBlur}
                name={field.name}
                inputRef={field.ref}
                min={earliest as IsoDate}
                aria-invalid={errors.startDate !== undefined}
                aria-describedby={[
                  `${id}-from-hint`,
                  errors.startDate === undefined ? "" : `${id}-from-error`,
                ]
                  .join(" ")
                  .trim()}
              />
              <FieldDescription id={`${id}-from-hint`}>
                {settled === undefined
                  ? t("detail.change.fromHint")
                  : t("detail.change.fromHintSettled", { date: short(settled) })}
              </FieldDescription>
              <ErrorLine id={`${id}-from-error`} error={errors.startDate} />
            </Field>
          )}
        />
        {filledFrom !== undefined && (
          <p className="text-sm text-muted-foreground">
            {t("detail.change.filled", { date: short(filledFrom) })}
          </p>
        )}
        <TermFields
          form={form}
          values={values}
          accounts={accounts}
          tree={tree}
          categories={categories}
          decimalPlaces={decimalPlaces}
        />
        <PreviewLine values={values} />
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" type="button" onClick={onDone}>
          {t("detail.cancel")}
        </Button>
        <Button type="submit" disabled={change.isPending}>
          {t("detail.change.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Edit name, window and end: sends only what changed; a blank end removes it. */
function EditForm({ householdId, scheduled, settled, onDone }: DialogProps) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const id = useId();
  const earliest = earliestAfterSettled(scheduled, settled);
  const schema = useMemo(
    () =>
      z.object({
        name: z.string().trim().min(1, t("form.nameRequired")).max(maxName, t("form.nameTooLong")),
        matchingWindow: z
          .string()
          .refine((text) => wholeNumber(text, 0, maxWindow) !== undefined, t("form.windowInvalid")),
        endDate: z.string(),
      }),
    [t],
  );
  const form = useForm<EditValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: scheduled.name,
      matchingWindow: String(scheduled.matching_window_days),
      endDate: scheduled.end_date ?? "",
    },
  });
  const { errors } = form.formState;
  const update = api.useMutation("patch", path);
  const unmapped =
    update.isError && updateProblemField(update.error, t) === undefined ? update.error : undefined;

  const submit = (submitted: EditValues) => {
    const body = updateOf(scheduled, submitted);
    if (Object.keys(body).length === 0) {
      infoToast(t("detail.change.nothingChanged"));
      onDone();
      return;
    }
    update.mutate(
      {
        params: {
          path: {
            realm_id: realmId,
            household_id: householdId,
            scheduled_transaction_id: scheduled.scheduled_transaction_id,
          },
        },
        body,
      },
      {
        onSuccess: (updated) => {
          void refreshAfterScheduledWrite(queryClient, householdId);
          infoToast(t("detail.edit.saved", { name: updated.name }));
          onDone();
        },
        onError: (error) => {
          const field = updateProblemField(error, t);
          if (field !== undefined) {
            form.setError(field.field, { message: field.message }, { shouldFocus: true });
          }
        },
      },
    );
  };

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        void form.handleSubmit(submit)(event);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("detail.edit.title", { name: scheduled.name })}</DialogTitle>
        <DialogDescription>{t("detail.edit.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {unmapped !== undefined && <FormAlert error={unmapped} />}
        <Field data-invalid={errors.name !== undefined}>
          <FieldLabel htmlFor={`${id}-name`}>{t("form.name")}</FieldLabel>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            aria-invalid={errors.name !== undefined}
            aria-describedby={errors.name === undefined ? undefined : `${id}-name-error`}
            {...form.register("name")}
          />
          <ErrorLine id={`${id}-name-error`} error={errors.name} />
        </Field>
        <Field data-invalid={errors.matchingWindow !== undefined}>
          <FieldLabel htmlFor={`${id}-window`}>{t("form.window")}</FieldLabel>
          <div className="flex items-center gap-2 text-sm">
            <Input
              id={`${id}-window`}
              className="w-16 text-right tabular-nums"
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={errors.matchingWindow !== undefined}
              aria-describedby={
                errors.matchingWindow === undefined ? undefined : `${id}-window-error`
              }
              {...form.register("matchingWindow")}
            />
            <span aria-hidden="true">{t("form.windowAfter")}</span>
          </div>
          <ErrorLine id={`${id}-window-error`} error={errors.matchingWindow} />
        </Field>
        <EndDateField
          form={form}
          id={`${id}-end`}
          label={t("detail.edit.endDate")}
          hint={t("detail.edit.endHint")}
          min={earliest}
        />
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" type="button" onClick={onDone}>
          {t("detail.cancel")}
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {t("detail.edit.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** An end date field over `endDate`, its calendar starting at `min`. */
function EndDateField({
  form,
  id,
  label,
  hint,
  min,
}: {
  form: UseFormReturn<EditValues>;
  id: string;
  label: string;
  hint: string;
  min: string;
}) {
  const { errors } = form.formState;
  return (
    <Controller
      control={form.control}
      name="endDate"
      render={({ field }) => (
        <Field data-invalid={errors.endDate !== undefined}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <DateInput
            id={id}
            value={field.value === "" ? null : (field.value as IsoDate)}
            onValueChange={(next) => {
              field.onChange(next ?? "");
            }}
            onBlur={field.onBlur}
            name={field.name}
            inputRef={field.ref}
            min={min as IsoDate}
            aria-invalid={errors.endDate !== undefined}
            aria-describedby={[`${id}-hint`, errors.endDate === undefined ? "" : `${id}-error`]
              .join(" ")
              .trim()}
          />
          <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
          <ErrorLine id={`${id}-error`} error={errors.endDate} />
        </Field>
      )}
    />
  );
}

/** End: the last date an Occurrence can fall on, from today or after the settled date. */
function EndForm({ householdId, scheduled, settled, onDone }: DialogProps) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const id = useId();
  const currentYear = Number(todayUtc().slice(0, 4));
  const earliest = earliestAfterSettled(scheduled, settled);
  const form = useForm<EditValues>({
    defaultValues: {
      name: scheduled.name,
      matchingWindow: String(scheduled.matching_window_days),
      endDate: defaultEnd(scheduled, settled, todayUtc()),
    },
  });
  const update = api.useMutation("patch", path);
  const unmapped =
    update.isError && updateProblemField(update.error, t) === undefined ? update.error : undefined;

  const submit = ({ endDate }: EditValues) => {
    if (endDate === "") {
      form.setError(
        "endDate",
        { message: t("form.endRequired", { example: formatDate(todayUtc()) }) },
        { shouldFocus: true },
      );
      return;
    }
    update.mutate(
      {
        params: {
          path: {
            realm_id: realmId,
            household_id: householdId,
            scheduled_transaction_id: scheduled.scheduled_transaction_id,
          },
        },
        body: { end_date: endDate },
      },
      {
        onSuccess: (updated) => {
          void refreshAfterScheduledWrite(queryClient, householdId);
          infoToast(
            t("detail.end.ended", {
              name: updated.name,
              date: formatDateShort(endDate as IsoDate, currentYear),
            }),
          );
          onDone();
        },
        onError: (error) => {
          const field = updateProblemField(error, t);
          if (field !== undefined) {
            form.setError("endDate", { message: field.message }, { shouldFocus: true });
          }
        },
      },
    );
  };

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        void form.handleSubmit(submit)(event);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("detail.end.title", { name: scheduled.name })}</DialogTitle>
        <DialogDescription>{t("detail.end.description")}</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {unmapped !== undefined && <FormAlert error={unmapped} />}
        <EndDateField
          form={form}
          id={`${id}-end`}
          label={t("detail.end.date")}
          hint={t("detail.end.hint")}
          min={earliest}
        />
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" type="button" onClick={onDone}>
          {t("detail.cancel")}
        </Button>
        <Button type="submit" disabled={update.isPending}>
          {t("detail.end.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Delete: for a mistake. Once an Occurrence was ever Matched or Skipped the
 * server refuses (409), and the dialog offers End it instead.
 */
function DeleteForm({
  householdId,
  scheduled,
  onDone,
  onEndInstead,
}: DialogProps & { onEndInstead: () => void }) {
  const realmId = useRealmId();
  const { t } = useTranslation("scheduled");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const infoToast = useInfoToast();
  const remove = api.useMutation("delete", path);
  const refused = remove.isError && isSettledRefusal(remove.error);
  const params = {
    path: {
      realm_id: realmId,
      household_id: householdId,
      scheduled_transaction_id: scheduled.scheduled_transaction_id,
    },
  };

  if (refused) {
    return (
      <>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("detail.delete.refusedTitle", { name: scheduled.name })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("detail.delete.refused", { name: scheduled.name })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("detail.cancel")}</AlertDialogCancel>
          <Button onClick={onEndInstead}>{t("detail.delete.endInstead")}</Button>
        </AlertDialogFooter>
      </>
    );
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>{t("detail.delete.title", { name: scheduled.name })}</AlertDialogTitle>
        <AlertDialogDescription>{t("detail.delete.description")}</AlertDialogDescription>
      </AlertDialogHeader>
      {remove.isError && <FormAlert error={remove.error} />}
      <AlertDialogFooter>
        <AlertDialogCancel>{t("detail.cancel")}</AlertDialogCancel>
        <Button
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => {
            remove.mutate(
              { params },
              {
                onSuccess: () => {
                  infoToast(t("detail.delete.deleted", { name: scheduled.name }));
                  onDone();
                  void navigate({
                    to: "/realms/$realmId/households/$householdId/scheduled",
                    params: { realmId, householdId },
                    search: { tab: "scheduled-transactions" },
                  }).then(() => {
                    // Its page reads 404 now: dropped, not read again.
                    queryClient.removeQueries({
                      queryKey: scheduledTransactionQuery(
                        api,
                        realmId,
                        householdId,
                        scheduled.scheduled_transaction_id,
                      ).queryKey,
                    });
                    return refreshAfterScheduledWrite(queryClient, householdId);
                  });
                },
              },
            );
          }}
        >
          {remove.isPending ? t("detail.delete.deleting") : t("detail.delete.confirm")}
        </Button>
      </AlertDialogFooter>
    </>
  );
}
