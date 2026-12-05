import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type FieldError as FormFieldError } from "react-hook-form";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { AmountInput } from "../../components/amount-input";
import { CategoryPicker } from "../../components/category-picker";
import { DateInput } from "../../components/date-input";
import { FormAlert } from "../../components/form-alert";
import { useInfoToast } from "../../components/toaster";
import { Button, buttonVariants } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "../../components/ui/radio-group";
import { flattenCategories, fitsSign } from "../../lib/categories";
import { formatDateShort, todayUtc, type IsoDate } from "../../lib/date";
import { takesPartInTransfers } from "../../lib/transfers";
import {
  creationOf,
  directions,
  emptyValues,
  endKinds,
  formKinds,
  previewCount,
  previewDates,
  problemField,
  scheduledFormSchema,
  suggestedName,
  targets,
  wholeNumber,
  maxWindow,
  type Direction,
  type ScheduledFormValues,
} from "./scheduled-form-model";
import { refreshAfterScheduledWrite } from "./scheduled-query";

const optionClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal";

/**
 * The page to add a Scheduled transaction (spec, "The create page"): one
 * column, the name filling itself in until typed, and a preview of its first
 * dates. Add goes back to the list with a toast.
 */
export function ScheduledForm({
  householdId,
  accountId,
}: {
  householdId: string;
  /** The Account to start with: the list's filter. */
  accountId: string | undefined;
}) {
  const { t } = useTranslation("scheduled");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const infoToast = useInfoToast();
  const id = useId();
  const fieldId = (name: string) => `${id}-${name}`;
  const errorId = (name: string) => `${id}-${name}-error`;
  const describedBy = (name: string, error: unknown, ...hints: (string | false)[]) =>
    [...hints, error === undefined ? false : errorId(name)].filter(Boolean).join(" ") || undefined;

  const path = { params: { path: { household_id: householdId } } };
  // The route's loader has read them; the Accounts come with the shell.
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/households/{household_id}/accounts",
    path,
  );
  const { data: tree } = api.useSuspenseQuery("get", "/households/{household_id}/categories", path);
  const { data: currencies } = api.useSuspenseQuery("get", "/currencies");
  const categories = useMemo(() => flattenCategories(tree.items), [tree]);

  const schema = useMemo(() => scheduledFormSchema(t), [t]);
  const [defaults] = useState(() =>
    emptyValues(
      accounts.items.find((account) => account.account_id === accountId)?.account_id ??
        accounts.items[0]?.account_id ??
        "",
      todayUtc(),
    ),
  );
  const form = useForm<ScheduledFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const { errors, isDirty } = form.formState;
  const values = { ...form.getValues(), ...useWatch({ control: form.control }) };

  const account = accounts.items.find(({ account_id }) => account_id === values.accountId);
  const currency = account?.currency ?? "";
  const decimalPlaces = currencies.items.find(({ code }) => code === currency)?.decimal_places ?? 2;
  const canTransfer = account !== undefined && takesPartInTransfers(account);
  // Another Account in the same currency that takes part in Transfers.
  const counterparts = accounts.items.filter(
    (other) =>
      other.account_id !== values.accountId &&
      other.currency === currency &&
      takesPartInTransfers(other),
  );
  const sign = values.direction === "IN" ? "in" : "out";

  // The name fills itself in until the member types one.
  const [nameTyped, setNameTyped] = useState(false);
  const autoName = suggestedName(
    values,
    {
      category: (categoryId) => categories.find(({ id: each }) => each === categoryId)?.name,
      account: (other) => accounts.items.find(({ account_id }) => account_id === other)?.name,
    },
    t,
  );
  useEffect(() => {
    if (!nameTyped && form.getValues("name") !== autoName) {
      form.setValue("name", autoName, { shouldValidate: form.formState.isSubmitted });
    }
  }, [autoName, nameTyped, form]);

  const create = api.useMutation("post", "/households/{household_id}/scheduled-transactions");
  const shown =
    create.error === null
      ? undefined
      : problemField(create.error, { currency, account: account?.name ?? "" }, t);
  const unmapped = create.isError && shown === undefined ? create.error : undefined;

  // Adding leaves the page on purpose; anything else with typed input asks first.
  const leaving = useRef(false);
  const blocker = useBlocker({
    shouldBlockFn: () => isDirty && !leaving.current,
    enableBeforeUnload: () => isDirty && !leaving.current,
    withResolver: true,
  });

  const submit = (submitted: ScheduledFormValues) => {
    create.mutate(
      { ...path, body: creationOf(submitted, currency) },
      {
        onSuccess: (created) => {
          void refreshAfterScheduledWrite(queryClient, householdId);
          infoToast(t("form.added", { name: created.name }));
          leaving.current = true;
          // Ticket 04 opens its page instead.
          void navigate({ to: "/households/$householdId/scheduled", params: { householdId } });
        },
        onError: (error) => {
          const field = problemField(error, { currency, account: account?.name ?? "" }, t);
          if (field !== undefined) {
            form.setError(field.field, { message: field.message }, { shouldFocus: true });
          }
        },
      },
    );
  };

  const switchDirection = (next: Direction) => {
    form.setValue("direction", next, { shouldDirty: true });
    // A Category the new direction doesn't take is cleared.
    const chosen = categories.find(({ id: each }) => each === form.getValues("categoryId"));
    if (chosen !== undefined && !fitsSign(chosen, next === "IN" ? "in" : "out")) {
      form.setValue("categoryId", null, { shouldDirty: true });
    }
  };

  const switchAccount = (next: string) => {
    form.setValue("accountId", next, { shouldDirty: true });
    const chosen = accounts.items.find(({ account_id }) => account_id === next);
    const counterpart = accounts.items.find(
      ({ account_id }) => account_id === form.getValues("counterpartId"),
    );
    if (
      counterpart !== undefined &&
      (counterpart.account_id === next || counterpart.currency !== chosen?.currency)
    ) {
      form.setValue("counterpartId", "");
    }
    if (chosen !== undefined && !takesPartInTransfers(chosen)) {
      form.setValue("target", "CATEGORY");
    }
  };

  const dates = previewDates(values);
  const currentYear = Number(todayUtc().slice(0, 4));
  const windowDays = wholeNumber(values.matchingWindow, 0, maxWindow);
  const dayOfMonth = wholeNumber(values.dayOfMonth, 1, 31);
  const startDay = values.startDate === "" ? "" : String(Number(values.startDate.slice(8, 10)));
  const unavailableKind =
    account?.kind === "LOAN" || account?.kind === "CRYPTO_WALLET" ? account.kind : "other";

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div className="grid gap-2">
        <Link
          to="/households/$householdId/scheduled"
          params={{ householdId }}
          className={buttonVariants({ variant: "link", className: "justify-self-start px-0" })}
        >
          <ChevronLeftIcon aria-hidden="true" />
          {t("form.back")}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t("form.newTitle")}</h1>
      </div>
      <Card>
        <CardContent>
          <form
            noValidate
            onSubmit={(event) => {
              void form.handleSubmit(submit)(event);
            }}
          >
            <FieldGroup>
              {unmapped !== undefined && <FormAlert error={unmapped} />}

              <Field data-invalid={errors.accountId !== undefined}>
                <FieldLabel htmlFor={fieldId("account")}>{t("form.account")}</FieldLabel>
                <NativeSelect
                  id={fieldId("account")}
                  className="w-full text-foreground"
                  aria-invalid={errors.accountId !== undefined}
                  aria-describedby={describedBy("account", errors.accountId)}
                  value={values.accountId}
                  onChange={(event) => {
                    switchAccount(event.target.value);
                  }}
                >
                  {accounts.items.map((each) => (
                    <NativeSelectOption key={each.account_id} value={each.account_id}>
                      {each.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <ErrorLine id={errorId("account")} error={errors.accountId} />
              </Field>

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
                        categories={tree.items}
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
                    {...(errors.amount?.message === undefined
                      ? {}
                      : { error: errors.amount.message })}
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
                <FieldDescription id={fieldId("party-hint")}>
                  {t("form.partyHint")}
                </FieldDescription>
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
                          values.kind === "WEEKLY"
                            ? t("form.weeksInterval")
                            : t("form.monthsInterval")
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
                      <FieldDescription id={fieldId("day-hint")}>
                        {t("form.lastDayHint")}
                      </FieldDescription>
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

              <Controller
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <Field data-invalid={errors.startDate !== undefined}>
                    <FieldLabel htmlFor={fieldId("start")}>{t("form.startsOn")}</FieldLabel>
                    <DateInput
                      id={fieldId("start")}
                      value={field.value === "" ? null : (field.value as IsoDate)}
                      onValueChange={(next) => {
                        field.onChange(next ?? "");
                      }}
                      onBlur={field.onBlur}
                      name={field.name}
                      inputRef={field.ref}
                      aria-invalid={errors.startDate !== undefined}
                      aria-describedby={describedBy(
                        "start",
                        errors.startDate,
                        field.value !== "" && field.value < todayUtc() && fieldId("start-hint"),
                      )}
                    />
                    {field.value !== "" && field.value < todayUtc() && (
                      <FieldDescription id={fieldId("start-hint")}>
                        {t("form.pastHint")}
                      </FieldDescription>
                    )}
                    <ErrorLine id={errorId("start")} error={errors.startDate} />
                  </Field>
                )}
              />

              <Choice
                legend={t("form.ends")}
                columns="grid-cols-3"
                options={endKinds.map((option) => ({
                  value: option,
                  label: t(`form.endKinds.${option}`),
                }))}
                value={values.ends}
                onChange={(next) => {
                  form.setValue("ends", next as ScheduledFormValues["ends"], {
                    shouldDirty: true,
                  });
                  form.clearErrors("ends");
                }}
                error={{ id: errorId("ends"), error: errors.ends }}
              >
                {values.ends === "ON" && (
                  <Controller
                    control={form.control}
                    name="endDate"
                    render={({ field }) => (
                      <Field data-invalid={errors.endDate !== undefined}>
                        <FieldLabel htmlFor={fieldId("end")}>{t("form.endDate")}</FieldLabel>
                        <DateInput
                          id={fieldId("end")}
                          value={field.value === "" ? null : (field.value as IsoDate)}
                          onValueChange={(next) => {
                            field.onChange(next ?? "");
                            form.clearErrors("ends");
                          }}
                          onBlur={field.onBlur}
                          name={field.name}
                          inputRef={field.ref}
                          {...(values.startDate === "" ? {} : { min: values.startDate as IsoDate })}
                          aria-invalid={errors.endDate !== undefined}
                          aria-describedby={describedBy("end", errors.endDate, fieldId("end-hint"))}
                        />
                        <FieldDescription id={fieldId("end-hint")}>
                          {t("form.endHint")}
                        </FieldDescription>
                        <ErrorLine id={errorId("end")} error={errors.endDate} />
                      </Field>
                    )}
                  />
                )}
                {values.ends === "AFTER" && (
                  <Field data-invalid={errors.occurrences !== undefined}>
                    <div className="flex items-center gap-2 text-sm">
                      <Input
                        className="w-20 text-right tabular-nums"
                        inputMode="numeric"
                        autoComplete="off"
                        aria-label={t("form.occurrences")}
                        aria-invalid={errors.occurrences !== undefined}
                        aria-describedby={describedBy("occurrences", errors.occurrences)}
                        {...form.register("occurrences", {
                          onChange: () => {
                            form.clearErrors("ends");
                          },
                        })}
                      />
                      <span aria-hidden="true">{t("form.occurrencesAfter")}</span>
                    </div>
                    <ErrorLine id={errorId("occurrences")} error={errors.occurrences} />
                  </Field>
                )}
              </Choice>

              <Field data-invalid={errors.name !== undefined}>
                <FieldLabel htmlFor={fieldId("name")}>{t("form.name")}</FieldLabel>
                <Input
                  id={fieldId("name")}
                  autoComplete="off"
                  aria-invalid={errors.name !== undefined}
                  aria-describedby={describedBy("name", errors.name)}
                  {...form.register("name", {
                    onChange: (event: { target: { value: string } }) => {
                      setNameTyped(event.target.value !== "");
                    },
                  })}
                />
                <ErrorLine id={errorId("name")} error={errors.name} />
              </Field>

              <details className="group grid gap-3">
                <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
                  {t("form.advanced")}
                </summary>
                <Field data-invalid={errors.matchingWindow !== undefined}>
                  <FieldLabel htmlFor={fieldId("window")}>{t("form.window")}</FieldLabel>
                  <div className="flex items-center gap-2 text-sm">
                    <Input
                      id={fieldId("window")}
                      className="w-16 text-right tabular-nums"
                      inputMode="numeric"
                      autoComplete="off"
                      aria-invalid={errors.matchingWindow !== undefined}
                      aria-describedby={describedBy(
                        "window",
                        errors.matchingWindow,
                        windowDays !== undefined && fieldId("window-hint"),
                      )}
                      {...form.register("matchingWindow")}
                    />
                    <span aria-hidden="true">{t("form.windowAfter")}</span>
                  </div>
                  {windowDays !== undefined && (
                    <FieldDescription id={fieldId("window-hint")}>
                      {t("form.windowHint", { count: windowDays })}
                    </FieldDescription>
                  )}
                  <ErrorLine id={errorId("window")} error={errors.matchingWindow} />
                </Field>
              </details>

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
                        : dates
                            .map((date) => formatDateShort(date as IsoDate, currentYear))
                            .join(", "),
                  })}
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={create.isPending}>
                  {t("form.submit")}
                </Button>
                <Link
                  to="/households/$householdId/scheduled"
                  params={{ householdId }}
                  className={buttonVariants({ variant: "outline" })}
                >
                  {t("form.cancel")}
                </Link>
              </div>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>

      <Dialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.status === "blocked") {
            blocker.reset();
          }
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("form.leave.title")}</DialogTitle>
            <DialogDescription>{t("form.leave.description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => blocker.reset?.()}>
              {t("form.leave.stay")}
            </Button>
            <Button variant="destructive" onClick={() => blocker.proceed?.()}>
              {t("form.leave.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ErrorLine({ id, error }: { id: string; error: FormFieldError | undefined }) {
  return error?.message === undefined ? null : <FieldError id={id}>{error.message}</FieldError>;
}

/**
 * A set of radio options under a legend, with what the chosen one needs
 * below it, and the group's own hint and error.
 */
function Choice({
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
