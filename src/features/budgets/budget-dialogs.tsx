import { zodResolver } from "@hookform/resolvers/zod";
import { TriangleAlertIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { useApi } from "../../api/context";
import { isProblem } from "../../api/problem";
import { AmountInput } from "../../components/amount-input";
import { FormAlert } from "../../components/form-alert";
import { MonthInput } from "../../components/month-input";
import { useInfoToast } from "../../components/toaster";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { FieldGroup } from "../../components/ui/field";
import { Label } from "../../components/ui/label";
import { RadioGroup, RadioGroupItem } from "../../components/ui/radio-group";
import { formatMoney, type Decimal } from "../../lib/money";
import type { Month } from "../../lib/month";
import { useBudget, useRefreshBudgets } from "../../lib/budget-query";
import {
  droppedBy,
  fromMonth,
  januariesOnly,
  nextChangeAfter,
  overrideAt,
  periodAt,
  problemField,
  recurringAt,
  type Budget,
  type BudgetOverride,
  type Period,
} from "./plan";
import { useBaseCurrency, usePlanText } from "./plan-text";
import { useRealmId } from "../../lib/realm-id";

/** The root Category a Budget dialog is about. */
export interface BudgetCategory {
  category_id: string;
  name: string;
}

/**
 * Which Budget dialog is open, and the month it starts from: the month being
 * viewed (the current month on Plans). An override dialog opened from a Month
 * tab row has its month fixed.
 */
export type BudgetDialog =
  | { type: "change"; category: BudgetCategory; month: Month }
  | { type: "end"; category: BudgetCategory; month: Month }
  | { type: "override"; category: BudgetCategory; month: Month; fixedMonth?: boolean };

/**
 * The plan dialogs (budgets spec, "The Budgets page and the Plans tab"):
 * Change Budget, End Budget and the Month override. Each reads the Category's
 * Budget when it opens.
 */
export function BudgetDialogs({
  householdId,
  dialog,
  onClose,
}: {
  householdId: string;
  dialog: BudgetDialog | null;
  onClose: () => void;
}) {
  // The dialog stays mounted while it closes, so its text doesn't vanish
  // mid-animation; each opening starts a new form.
  const [shown, setShown] = useState(dialog);
  const [opening, setOpening] = useState(0);
  if (dialog !== null && dialog !== shown) {
    setShown(dialog);
    setOpening(opening + 1);
  }

  return (
    <Dialog
      open={dialog !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent>
        {shown !== null && (
          <BudgetLoaded key={opening} householdId={householdId} category={shown.category}>
            {(budget) => (
              <DialogForm
                householdId={householdId}
                dialog={shown}
                budget={budget}
                onDone={onClose}
              />
            )}
          </BudgetLoaded>
        )}
      </DialogContent>
    </Dialog>
  );
}

function BudgetLoaded({
  householdId,
  category,
  children,
}: {
  householdId: string;
  category: BudgetCategory;
  children: (budget: Budget) => ReactNode;
}) {
  const { t } = useTranslation("budgets");
  const budget = useBudget(householdId, category.category_id);
  if (budget.data !== undefined) {
    return children(budget.data);
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{category.name}</DialogTitle>
        <DialogDescription>{t("dialogs.loading")}</DialogDescription>
      </DialogHeader>
      {budget.isError && <FormAlert error={budget.error} />}
    </>
  );
}

function DialogForm({
  householdId,
  dialog,
  budget,
  onDone,
}: {
  householdId: string;
  dialog: BudgetDialog;
  budget: Budget;
  onDone: () => void;
}) {
  switch (dialog.type) {
    case "change":
      return (
        <ChangeForm
          householdId={householdId}
          category={dialog.category}
          budget={budget}
          month={dialog.month}
          onDone={onDone}
        />
      );
    case "end":
      return (
        <EndForm
          householdId={householdId}
          category={dialog.category}
          budget={budget}
          month={dialog.month}
          onDone={onDone}
        />
      );
    case "override":
      return (
        <OverrideForm
          householdId={householdId}
          category={dialog.category}
          budget={budget}
          month={dialog.month}
          fixedMonth={dialog.fixedMonth ?? false}
          onDone={onDone}
        />
      );
  }
}

/** The Base currency and its decimal places, for the Amount field. */
function useCurrency(householdId: string) {
  const { api } = useApi();
  const currency = useBaseCurrency(householdId);
  const currencies = api.useQuery("get", "/currencies");
  const decimalPlaces =
    currencies.data?.items.find(({ code }) => code === currency)?.decimal_places ?? 2;
  return { currency, decimalPlaces, currencies };
}

/** The Amount field's own checks, before anything is sent: blank or negative. */
function useAmountSchema() {
  const { t } = useTranslation("budgets");
  return z.custom<Decimal | null>().superRefine((amount, context) => {
    if (amount === null) {
      context.addIssue({ code: "custom", message: t("dialogs.amountRequired") });
    } else if (amount.startsWith("-")) {
      context.addIssue({ code: "custom", message: t("dialogs.amountNegative") });
    }
  });
}

const problemText = (error: unknown) =>
  isProblem(error) ? (error.detail ?? error.title) : undefined;

/** "Dropped December 2028's €1,600.00 override.", from the answer, which is the truth. */
function useDroppedText(currency: string) {
  const { t } = useTranslation("budgets");
  const text = usePlanText(currency);
  return (dropped: readonly BudgetOverride[]) =>
    dropped.length === 0
      ? undefined
      : t("toasts.dropped", { count: dropped.length, list: text.overrides(dropped) });
}

/** The note shown while a draft would drop Month overrides. */
function DroppedNote({ dropped, currency }: { dropped: BudgetOverride[]; currency: string }) {
  const { t } = useTranslation("budgets");
  const text = usePlanText(currency);
  if (dropped.length === 0) {
    return null;
  }
  return (
    <p className="flex gap-2 text-sm">
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {t("dialogs.dropped.note", { count: dropped.length, list: text.overrides(dropped) })}
    </p>
  );
}

/**
 * The confirmation step on Save while overrides would be dropped: what goes,
 * with Back and the dialog's own submit.
 */
function ConfirmDrops({
  dropped,
  currency,
  submit,
  pending,
  onBack,
}: {
  dropped: BudgetOverride[];
  currency: string;
  submit: string;
  pending: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation("budgets");
  const text = usePlanText(currency);
  return (
    <>
      <div className="grid gap-2">
        <h3
          // Focus lands here, as the Save that opened this step is gone.
          ref={(heading) => {
            heading?.focus();
          }}
          tabIndex={-1}
          className="font-medium outline-none"
        >
          {t("dialogs.dropped.confirm", { count: dropped.length })}
        </h3>
        <ul className="grid list-disc gap-1 pl-5 text-sm">
          {dropped.map((override) => (
            <li key={override.month}>
              {t("dialogs.dropped.confirmItem", {
                month: text.month(override.month),
                amount: formatMoney(override.amount),
              })}
            </li>
          ))}
        </ul>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          {t("dialogs.back")}
        </Button>
        <Button type="submit" disabled={pending}>
          {submit}
        </Button>
      </DialogFooter>
    </>
  );
}

/** Sends a change, then says what happened, dropped overrides included. */
function useChangeBudget(householdId: string, category: BudgetCategory, currency: string) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const { api } = useApi();
  const refresh = useRefreshBudgets(householdId);
  const toast = useInfoToast();
  const droppedText = useDroppedText(currency);
  const text = usePlanText(currency);
  const mutation = api.useMutation(
    "post",
    "/realms/{realm_id}/households/{household_id}/budgets/{category_id}/changes",
  );
  const send = (
    body: { from_month: Month; period: string; amount?: Decimal },
    options: { onDone: () => void; onError: (error: unknown) => void },
  ) => {
    mutation.mutate(
      {
        params: {
          path: { realm_id: realmId, household_id: householdId, category_id: category.category_id },
        },
        body: {
          from_month: body.from_month,
          period: body.period,
          ...(body.amount === undefined ? {} : { amount: { amount: body.amount, currency } }),
        },
      },
      {
        onSuccess: ({ dropped_overrides }) => {
          void refresh();
          const names = { category: category.name, month: text.month(body.from_month) };
          toast(
            body.amount === undefined ? t("toasts.ended", names) : t("toasts.changed", names),
            undefined,
            droppedText(dropped_overrides),
          );
          options.onDone();
        },
        onError: options.onError,
      },
    );
  };
  return { mutation, send };
}

function ChangeForm({
  householdId,
  category,
  budget,
  month,
  onDone,
}: {
  householdId: string;
  category: BudgetCategory;
  budget: Budget;
  month: Month;
  onDone: () => void;
}) {
  const { t } = useTranslation("budgets");
  const { currency, decimalPlaces, currencies } = useCurrency(householdId);
  const text = usePlanText(currency);
  const { mutation, send } = useChangeBudget(householdId, category, currency);
  const [step, setStep] = useState<"form" | "confirm">("form");

  const inForce = periodAt(budget, month);
  const defaultPeriod: Period = inForce === "YEARLY" ? "YEARLY" : "MONTHLY";
  const defaultFrom = fromMonth(budget, defaultPeriod, month);
  const schema = z.object({
    period: z.enum(["MONTHLY", "YEARLY"]),
    from: z.custom<Month>(),
    amount: useAmountSchema(),
  });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      period: defaultPeriod,
      from: defaultFrom,
      amount: recurringAt(budget, defaultFrom)?.amount?.amount ?? null,
    },
  });
  const { errors } = form.formState;
  const [period, chosenFrom, amount] = useWatch({
    control: form.control,
    name: ["period", "from", "amount"],
  });
  const januaries = januariesOnly(budget, period, chosenFrom);
  const from = fromMonth(budget, period, chosenFrom);
  // Any amount stands for the draft's: only whether it plans monthly matters.
  const dropped = droppedBy(budget, { from, period, amount: amount ?? "0" });
  const next = nextChangeAfter(budget, from);
  const adding = periodAt(budget, from) === undefined;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {t(adding ? "dialogs.change.addTitle" : "dialogs.change.changeTitle", {
            category: category.name,
          })}
        </DialogTitle>
        <DialogDescription>{t("dialogs.currency", { currency })}</DialogDescription>
      </DialogHeader>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit((values) => {
            if (values.amount === null) {
              return;
            }
            if (step === "form" && dropped.length > 0) {
              setStep("confirm");
              return;
            }
            send(
              { from_month: from, period: values.period, amount: values.amount },
              {
                onDone,
                onError: (error) => {
                  setStep("form");
                  showOnField(form, error, { from: "from", amount: "amount" });
                },
              },
            );
          })(event);
        }}
      >
        {step === "confirm" ? (
          <ConfirmDrops
            dropped={dropped}
            currency={currency}
            submit={mutation.isPending ? t("dialogs.saving") : t("dialogs.save")}
            pending={mutation.isPending}
            onBack={() => {
              setStep("form");
            }}
          />
        ) : (
          <FieldGroup>
            {mutation.isError && problemField(mutation.error) === "form" && (
              <FormAlert error={mutation.error} />
            )}
            {currencies.isError && <FormAlert error={currencies.error} />}
            <PeriodField form={form} />
            <Controller
              control={form.control}
              name="from"
              render={({ field }) => (
                <MonthInput
                  label={t("dialogs.change.from")}
                  value={from}
                  onValueChange={field.onChange}
                  januariesOnly={januaries}
                  yearRef={field.ref}
                  {...(januaries ? { description: t("dialogs.januaryNote") } : {})}
                  {...(errors.from?.message === undefined ? {} : { error: errors.from.message })}
                />
              )}
            />
            <Controller
              control={form.control}
              name="amount"
              render={({ field }) => (
                <AmountInput
                  label={t(`dialogs.change.amount.${period}`)}
                  currency={currency}
                  decimalPlaces={decimalPlaces}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  name={field.name}
                  inputRef={field.ref}
                  required
                  {...(errors.amount?.message === undefined
                    ? {}
                    : { error: errors.amount.message })}
                />
              )}
            />
            <p className="text-sm text-muted-foreground">
              {next === undefined
                ? t("dialogs.change.fromOn", { month: text.month(from) })
                : t("dialogs.change.untilNext", {
                    month: text.month(from),
                    next:
                      next.amount === undefined
                        ? t("dialogs.change.nextEnd", { month: text.month(next.from_month) })
                        : t("dialogs.change.nextPlan", {
                            month: text.month(next.from_month),
                            plan: text.plan(next.period, next.amount.amount),
                          }),
                  })}
            </p>
            <DroppedNote dropped={dropped} currency={currency} />
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? t("dialogs.saving") : t("dialogs.save")}
            </Button>
          </FieldGroup>
        )}
      </form>
    </>
  );
}

function PeriodField({
  form,
}: {
  form: UseFormReturn<{ period: Period; from: Month; amount: Decimal | null }>;
}) {
  const { t } = useTranslation("budgets");
  const labelId = useId();
  return (
    <Controller
      control={form.control}
      name="period"
      render={({ field }) => (
        <div className="grid gap-2">
          <p id={labelId} className="text-sm font-medium">
            {t("dialogs.change.period")}
          </p>
          <RadioGroup
            aria-labelledby={labelId}
            value={field.value}
            onValueChange={(next: Period) => {
              field.onChange(next);
            }}
            className="grid-cols-2"
          >
            {(["MONTHLY", "YEARLY"] as const).map((option) => (
              <Label
                key={option}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3"
              >
                <RadioGroupItem value={option} />
                {t(`dialogs.change.${option}`)}
              </Label>
            ))}
          </RadioGroup>
        </div>
      )}
    />
  );
}

/**
 * Puts a refused write's text on its field (hand-off, "Validation, mapped to
 * field errors"). The Category problems, and anything else, show in the
 * form's alert from the mutation's error.
 */
function showOnField<Fields extends Record<string, unknown>>(
  form: UseFormReturn<Fields>,
  error: unknown,
  fields: Partial<Record<"from" | "amount" | "month", keyof Fields & string>>,
) {
  const target = problemField(error);
  const name = target === "form" ? undefined : fields[target];
  const message = problemText(error);
  if (name !== undefined && message !== undefined) {
    // The names are the form's own fields.
    form.setError(name as Parameters<typeof form.setError>[0], { message }, { shouldFocus: true });
  }
}

function EndForm({
  householdId,
  category,
  budget,
  month,
  onDone,
}: {
  householdId: string;
  category: BudgetCategory;
  budget: Budget;
  month: Month;
  onDone: () => void;
}) {
  const { t } = useTranslation("budgets");
  const currency = useBaseCurrency(householdId);
  const text = usePlanText(currency);
  const { mutation, send } = useChangeBudget(householdId, category, currency);
  const [step, setStep] = useState<"form" | "confirm">("form");
  const form = useForm<{ from: Month }>({ defaultValues: { from: month } });
  const { errors } = form.formState;
  // Ending keeps the period in force, so a yearly Budget ends from a January.
  const chosenFrom = useWatch({ control: form.control, name: "from" });
  const januaries = januariesOnly(budget, "MONTHLY", chosenFrom);
  const from = fromMonth(budget, "MONTHLY", chosenFrom);
  const period = periodAt(budget, from) ?? "MONTHLY";
  const dropped = droppedBy(budget, { from, period });
  const submit = mutation.isPending ? t("dialogs.end.ending") : t("dialogs.end.submit");

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("dialogs.end.title", { category: category.name })}</DialogTitle>
        <DialogDescription>{t("dialogs.end.description")}</DialogDescription>
      </DialogHeader>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(() => {
            if (step === "form" && dropped.length > 0) {
              setStep("confirm");
              return;
            }
            send(
              { from_month: from, period },
              {
                onDone,
                onError: (error) => {
                  setStep("form");
                  showOnField(form, error, { from: "from" });
                },
              },
            );
          })(event);
        }}
      >
        {step === "confirm" ? (
          <ConfirmDrops
            dropped={dropped}
            currency={currency}
            submit={submit}
            pending={mutation.isPending}
            onBack={() => {
              setStep("form");
            }}
          />
        ) : (
          <FieldGroup>
            {mutation.isError && problemField(mutation.error) !== "from" && (
              <FormAlert error={mutation.error} />
            )}
            <Controller
              control={form.control}
              name="from"
              render={({ field }) => (
                <MonthInput
                  label={t("dialogs.end.from")}
                  value={from}
                  onValueChange={field.onChange}
                  januariesOnly={januaries}
                  yearRef={field.ref}
                  {...(januaries ? { description: t("dialogs.januaryNote") } : {})}
                  {...(errors.from?.message === undefined ? {} : { error: errors.from.message })}
                />
              )}
            />
            <p className="text-sm text-muted-foreground">
              {t("dialogs.end.hint", { month: text.month(from) })}
            </p>
            <DroppedNote dropped={dropped} currency={currency} />
            <Button type="submit" disabled={mutation.isPending}>
              {submit}
            </Button>
          </FieldGroup>
        )}
      </form>
    </>
  );
}

/** Goes back to the Recurring amount in a month: clears its override. */
export function useClearOverride(householdId: string) {
  const { api } = useApi();
  const refresh = useRefreshBudgets(householdId);
  return api.useMutation(
    "delete",
    "/realms/{realm_id}/households/{household_id}/budgets/{category_id}/overrides/{month}",
    { onSuccess: () => void refresh() },
  );
}

function OverrideForm({
  householdId,
  category,
  budget,
  month: initialMonth,
  fixedMonth,
  onDone,
}: {
  householdId: string;
  category: BudgetCategory;
  budget: Budget;
  month: Month;
  fixedMonth: boolean;
  onDone: () => void;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("budgets");
  const { api } = useApi();
  const { currency, decimalPlaces, currencies } = useCurrency(householdId);
  const text = usePlanText(currency);
  const refresh = useRefreshBudgets(householdId);
  const toast = useInfoToast();
  const set = api.useMutation(
    "put",
    "/realms/{realm_id}/households/{household_id}/budgets/{category_id}/overrides/{month}",
  );
  const clear = useClearOverride(householdId);
  const schema = z.object({ month: z.custom<Month>(), amount: useAmountSchema() });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      month: initialMonth,
      amount: overrideAt(budget, initialMonth)?.amount.amount ?? null,
    },
  });
  const { errors } = form.formState;
  const month = useWatch({ control: form.control, name: "month" });
  const recurring = periodAt(budget, month) === "MONTHLY" ? recurringAt(budget, month) : undefined;
  const override = overrideAt(budget, month);
  const names = { category: category.name, month: text.month(month) };
  const path = {
    realm_id: realmId,
    household_id: householdId,
    category_id: category.category_id,
    month,
  };
  const failed = set.isError ? set.error : clear.isError ? clear.error : undefined;

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {fixedMonth
            ? t(
                // From a Month tab row that has an override, it changes it.
                overrideAt(budget, initialMonth) === undefined
                  ? "dialogs.override.fixedTitle"
                  : "dialogs.override.changeTitle",
                names,
              )
            : t("dialogs.override.title", names)}
        </DialogTitle>
        <DialogDescription>{t("dialogs.override.description")}</DialogDescription>
      </DialogHeader>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit((values) => {
            if (values.amount === null) {
              return;
            }
            set.mutate(
              { params: { path }, body: { amount: { amount: values.amount, currency } } },
              {
                onSuccess: () => {
                  void refresh();
                  toast(t("toasts.overrideSet", names));
                  onDone();
                },
                onError: (error) => {
                  // With the month fixed, its refusal belongs on the amount.
                  showOnField(form, error, {
                    month: fixedMonth ? "amount" : "month",
                    amount: "amount",
                  });
                },
              },
            );
          })(event);
        }}
      >
        <FieldGroup>
          {failed !== undefined && problemField(failed) === "form" && <FormAlert error={failed} />}
          {currencies.isError && <FormAlert error={currencies.error} />}
          {!fixedMonth && (
            <Controller
              control={form.control}
              name="month"
              render={({ field }) => (
                <MonthInput
                  label={t("dialogs.override.month")}
                  value={field.value}
                  onValueChange={field.onChange}
                  yearRef={field.ref}
                  {...(errors.month?.message === undefined ? {} : { error: errors.month.message })}
                />
              )}
            />
          )}
          <Controller
            control={form.control}
            name="amount"
            render={({ field }) => (
              <AmountInput
                label={t("dialogs.override.amount")}
                currency={currency}
                decimalPlaces={decimalPlaces}
                value={field.value}
                onValueChange={field.onChange}
                onBlur={field.onBlur}
                name={field.name}
                inputRef={field.ref}
                required
                description={
                  recurring?.amount === undefined
                    ? t("dialogs.override.noMonthly", names)
                    : t("dialogs.override.recurring", {
                        amount: text.money(recurring.amount.amount),
                      })
                }
                {...(errors.amount?.message === undefined ? {} : { error: errors.amount.message })}
              />
            )}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={set.isPending || clear.isPending}>
              {set.isPending ? t("dialogs.saving") : t("dialogs.save")}
            </Button>
            {override !== undefined && (
              <Button
                type="button"
                variant="outline"
                disabled={set.isPending || clear.isPending}
                onClick={() => {
                  clear.mutate(
                    { params: { path } },
                    {
                      onSuccess: () => {
                        toast(t("toasts.overrideCleared", names));
                        onDone();
                      },
                    },
                  );
                }}
              >
                {t("dialogs.override.back")}
              </Button>
            )}
          </div>
        </FieldGroup>
      </form>
    </>
  );
}
