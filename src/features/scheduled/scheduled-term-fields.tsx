import { useId, type ReactNode } from "react";
import { Controller, type FieldError as FormFieldError, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";

import type { components } from "../../api/schema.gen";
import { AmountInput } from "../../components/amount-input";
import { CategoryPicker } from "../../components/category-picker";
import {
  FieldDescription,
  FieldError,
  FieldLegend,
  FieldSet,
  Field,
  FieldLabel,
} from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "../../components/ui/radio-group";
import { fitsSign, type CategoryNode, type FlatCategory } from "../../lib/categories";
import { formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import { takesPartInTransfers } from "../../lib/transfers";
import {
  directions,
  formKinds,
  previewCount,
  previewDates,
  targets,
  wholeNumber,
  type Direction,
  type ScheduledFormValues,
} from "./scheduled-form-model";

type Account = components["schemas"]["Account"];

const optionClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal";

/**
 * What a term expects, as the create page and the Change dialog ask for it
 * (spec, "The create page"): Money in / out, a Category or a Transfer, the
 * amount and its difference, the Party and how it repeats.
 */
export function TermFields({
  form,
  values,
  accounts,
  tree,
  categories,
  decimalPlaces,
}: {
  form: UseFormReturn<ScheduledFormValues>;
  /** The form's values as watched. */
  values: ScheduledFormValues;
  accounts: readonly Account[];
  tree: readonly CategoryNode[];
  categories: readonly FlatCategory[];
  decimalPlaces: number;
}) {
  const { t } = useTranslation("scheduled");
  const id = useId();
  const fieldId = (name: string) => `${id}-${name}`;
  const errorId = (name: string) => `${id}-${name}-error`;
  const describedBy = (name: string, error: unknown, ...hints: (string | false)[]) =>
    [...hints, error === undefined ? false : errorId(name)].filter(Boolean).join(" ") || undefined;
  const { errors } = form.formState;

  const account = accounts.find(({ account_id }) => account_id === values.accountId);
  const currency = account?.currency ?? "";
  const canTransfer = account !== undefined && takesPartInTransfers(account);
  // Another Account in the same currency that takes part in Transfers.
  const counterparts = accounts.filter(
    (other) =>
      other.account_id !== values.accountId &&
      other.currency === currency &&
      takesPartInTransfers(other),
  );
  const sign = values.direction === "IN" ? "in" : "out";
  const dayOfMonth = wholeNumber(values.dayOfMonth, 1, 31);
  const startDay = values.startDate === "" ? "" : String(Number(values.startDate.slice(8, 10)));
  const unavailableKind =
    account?.kind === "LOAN" || account?.kind === "CRYPTO_WALLET" ? account.kind : "other";

  const switchDirection = (next: Direction) => {
    form.setValue("direction", next, { shouldDirty: true });
    // A Category the new direction doesn't take is cleared.
    const chosen = categories.find(({ id: each }) => each === form.getValues("categoryId"));
    if (chosen !== undefined && !fitsSign(chosen, next === "IN" ? "in" : "out")) {
      form.setValue("categoryId", null, { shouldDirty: true });
    }
  };

  return (
    <>
      <Choice
        legend={t("form.direction")}
        options={directions.map((option) => ({
          value: option,
          label: t(`form.directions.${option}`),
        }))}
        value={values.direction}
        onChange={(next) => {
          switchDirection(next as Direction);
        }}
      />

      <Choice
        legend={t("form.target")}
        options={targets.map((option) => ({
          value: option,
          label: t(`form.targets.${option}`),
          disabled: option === "TRANSFER" && !canTransfer,
        }))}
        value={values.target}
        onChange={(next) => {
          form.setValue("target", next as ScheduledFormValues["target"], {
            shouldDirty: true,
          });
        }}
        hint={
          canTransfer || account === undefined
            ? undefined
            : {
                id: fieldId("target-hint"),
                text: t(`form.transferUnavailable.${unavailableKind}`, {
                  account: account.name,
                }),
              }
        }
        error={{ id: errorId("target"), error: errors.target }}
      />

      {values.target === "CATEGORY" ? (
        <Controller
          control={form.control}
          name="categoryId"
          render={({ field }) => (
            <Field data-invalid={errors.categoryId !== undefined}>
              <FieldLabel id={fieldId("category-label")} htmlFor={fieldId("category")}>
                {t("form.category")}
              </FieldLabel>
              <CategoryPicker
                id={fieldId("category")}
                label={{ id: fieldId("category-label") }}
                categories={tree}
                value={field.value}
                onValueChange={field.onChange}
                sign={sign}
                includeUncategorised={false}
                onBlur={field.onBlur}
                name={field.name}
                inputRef={field.ref}
                aria-invalid={errors.categoryId !== undefined}
                aria-describedby={describedBy("category", errors.categoryId)}
              />
              <ErrorLine id={errorId("category")} error={errors.categoryId} />
            </Field>
          )}
        />
      ) : (
        <Field data-invalid={errors.counterpartId !== undefined}>
          <FieldLabel htmlFor={fieldId("counterpart")}>
            {values.direction === "OUT" ? t("form.toAccount") : t("form.fromAccount")}
          </FieldLabel>
          <NativeSelect
            id={fieldId("counterpart")}
            className="w-full text-foreground"
            aria-invalid={errors.counterpartId !== undefined}
            aria-describedby={describedBy(
              "counterpart",
              errors.counterpartId,
              fieldId("counterpart-hint"),
            )}
            {...form.register("counterpartId")}
          >
            <NativeSelectOption value="" disabled>
              {counterparts.length === 0
                ? t("form.noCounterparts", { currency })
                : t("form.counterpartRequired")}
            </NativeSelectOption>
            {counterparts.map((other) => (
              <NativeSelectOption key={other.account_id} value={other.account_id}>
                {other.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription id={fieldId("counterpart-hint")}>
            {t("form.counterpartHint", { account: account?.name ?? "" })}
          </FieldDescription>
          <ErrorLine id={errorId("counterpart")} error={errors.counterpartId} />
        </Field>
      )}

      <Controller
        control={form.control}
        name="amount"
        render={({ field }) => (
          <AmountInput
            label={t("form.amount")}
            currency={currency}
            decimalPlaces={decimalPlaces}
            value={field.value}
            onValueChange={field.onChange}
            onBlur={field.onBlur}
            name={field.name}
            inputRef={field.ref}
            {...(errors.amount?.message === undefined ? {} : { error: errors.amount.message })}
          />
        )}
      />

      <Controller
        control={form.control}
        name="tolerance"
        render={({ field }) => (
          <AmountInput
            label={t("form.tolerance")}
            currency={currency}
            decimalPlaces={decimalPlaces}
            value={field.value}
            onValueChange={field.onChange}
            onBlur={field.onBlur}
            name={field.name}
            inputRef={field.ref}
            description={t("form.toleranceHint")}
            {...(errors.tolerance?.message === undefined
              ? {}
              : { error: errors.tolerance.message })}
          />
        )}
      />

      <Field data-invalid={errors.party !== undefined}>
        <FieldLabel htmlFor={fieldId("party")}>{t("form.party")}</FieldLabel>
        <Input
          id={fieldId("party")}
          autoComplete="off"
          aria-invalid={errors.party !== undefined}
          aria-describedby={describedBy("party", errors.party, fieldId("party-hint"))}
          {...form.register("party")}
        />
        <FieldDescription id={fieldId("party-hint")}>{t("form.partyHint")}</FieldDescription>
        <ErrorLine id={errorId("party")} error={errors.party} />
      </Field>

      <Choice
        legend={t("form.repeats")}
        columns="grid-cols-2 sm:grid-cols-4"
        options={formKinds.map((option) => ({
          value: option,
          label: t(`form.kinds.${option}`),
        }))}
        value={values.kind}
        onChange={(next) => {
          form.setValue("kind", next as ScheduledFormValues["kind"], {
            shouldDirty: true,
          });
        }}
        error={{ id: errorId("kind"), error: errors.kind }}
      >
        {(values.kind === "WEEKLY" || values.kind === "MONTHLY") && (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span aria-hidden="true">{t("form.every")}</span>
              <Input
                className="w-16 text-right tabular-nums"
                inputMode="numeric"
                autoComplete="off"
                aria-label={
                  values.kind === "WEEKLY" ? t("form.weeksInterval") : t("form.monthsInterval")
                }
                aria-invalid={errors.interval !== undefined}
                aria-describedby={describedBy("interval", errors.interval)}
                {...form.register("interval")}
              />
              <span aria-hidden="true">
                {values.kind === "WEEKLY" ? t("form.weeksAfter") : t("form.monthsAfter")}
              </span>
              {values.kind === "MONTHLY" && (
                <Input
                  className="w-16 text-right tabular-nums"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={startDay}
                  aria-label={t("form.dayOfMonth")}
                  aria-invalid={errors.dayOfMonth !== undefined}
                  aria-describedby={describedBy(
                    "day",
                    errors.dayOfMonth,
                    (dayOfMonth ?? Number(startDay)) > 28 && fieldId("day-hint"),
                  )}
                  {...form.register("dayOfMonth")}
                />
              )}
            </div>
            {values.kind === "MONTHLY" && (dayOfMonth ?? Number(startDay)) > 28 && (
              <FieldDescription id={fieldId("day-hint")}>{t("form.lastDayHint")}</FieldDescription>
            )}
            <ErrorLine id={errorId("interval")} error={errors.interval} />
            <ErrorLine id={errorId("day")} error={errors.dayOfMonth} />
          </div>
        )}
        {values.kind === "YEARLY" && (
          <FieldDescription>
            {t("form.yearlyHint")} {t("form.leapDayHint")}
          </FieldDescription>
        )}
      </Choice>
    </>
  );
}

/** "First Occurrences: Jan 1, Feb 1, …": the first dates the draft would produce. */
export function PreviewLine({ values }: { values: ScheduledFormValues }) {
  const { t } = useTranslation("scheduled");
  const dates = previewDates(values);
  const currentYear = Number(todayUtc().slice(0, 4));
  return (
    <>
      {dates.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t("form.preview", {
            dates:
              dates.length === previewCount
                ? t("form.previewMore", {
                    dates: dates
                      .map((date) => formatDateShort(date as IsoDate, currentYear))
                      .join(", "),
                  })
                : dates.map((date) => formatDateShort(date as IsoDate, currentYear)).join(", "),
          })}
        </p>
      )}
    </>
  );
}

export function ErrorLine({ id, error }: { id: string; error: FormFieldError | undefined }) {
  return error?.message === undefined ? null : <FieldError id={id}>{error.message}</FieldError>;
}

/**
 * A set of radio options under a legend, with what the chosen one needs
 * below it, and the group's own hint and error.
 */
export function Choice({
  legend,
  options,
  value,
  onChange,
  columns = "grid-cols-2",
  hint,
  error,
  children,
}: {
  legend: string;
  options: { value: string; label: string; disabled?: boolean }[];
  value: string;
  onChange: (next: string) => void;
  columns?: string;
  hint?: { id: string; text: string } | undefined;
  error?: { id: string; error: FormFieldError | undefined };
  children?: ReactNode;
}) {
  const legendId = useId();
  const invalid = error?.error !== undefined;
  const describedBy =
    [hint?.id, invalid ? error.id : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <FieldSet data-invalid={invalid}>
      <FieldLegend id={legendId} variant="label">
        {legend}
      </FieldLegend>
      <RadioGroup
        aria-labelledby={legendId}
        value={value}
        onValueChange={onChange}
        aria-describedby={describedBy}
        className={columns}
      >
        {options.map((option) => (
          <Label
            key={option.value}
            className={`${optionClass} ${option.disabled === true ? "cursor-not-allowed opacity-60" : ""}`}
          >
            <RadioGroupItem value={option.value} disabled={option.disabled} />
            {option.label}
          </Label>
        ))}
      </RadioGroup>
      {hint !== undefined && <FieldDescription id={hint.id}>{hint.text}</FieldDescription>}
      {children}
      {error !== undefined && <ErrorLine id={error.id} error={error.error} />}
    </FieldSet>
  );
}
