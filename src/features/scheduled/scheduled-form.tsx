import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select";
import { flattenCategories } from "../../lib/categories";
import { todayUtc, type IsoDate } from "../../lib/date";
import { takesPartInTransfers } from "../../lib/transfers";
import {
  creationOf,
  emptyValues,
  endKinds,
  problemField,
  scheduledFormSchema,
  suggestedName,
  wholeNumber,
  maxWindow,
  type ScheduledFormValues,
} from "./scheduled-form-model";
import { refreshAfterScheduledWrite } from "./scheduled-query";
import { Choice, ErrorLine, PreviewLine, TermFields } from "./scheduled-term-fields";
import { useRealmId } from "../../lib/realm-id";

/**
 * The page to add a Scheduled transaction (spec, "The create page"): one
 * column, the name filling itself in until typed, and a preview of its first
 * dates. Add opens its page with a toast.
 */
export function ScheduledForm({
  householdId,
  accountId,
}: {
  householdId: string;
  /** The Account to start with: the list's filter. */
  accountId: string | undefined;
}) {
  const realmId = useRealmId();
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

  const path = { params: { path: { realm_id: realmId, household_id: householdId } } };
  // The route's loader has read them; the Accounts come with the shell.
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    path,
  );
  const { data: tree } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    path,
  );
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

  const create = api.useMutation(
    "post",
    "/realms/{realm_id}/households/{household_id}/scheduled-transactions",
  );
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
          void navigate({
            to: "/realms/$realmId/households/$householdId/scheduled/$scheduledTransactionId",
            params: {
              realmId,
              householdId,
              scheduledTransactionId: created.scheduled_transaction_id,
            },
          });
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

  const windowDays = wholeNumber(values.matchingWindow, 0, maxWindow);

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div className="grid gap-2">
        <Link
          to="/realms/$realmId/households/$householdId/scheduled"
          params={{ realmId, householdId }}
          search={{ tab: "scheduled-transactions" }}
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

              <TermFields
                form={form}
                values={values}
                accounts={accounts.items}
                tree={tree.items}
                categories={categories}
                decimalPlaces={decimalPlaces}
              />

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

              <PreviewLine values={values} />

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={create.isPending}>
                  {t("form.submit")}
                </Button>
                <Link
                  to="/realms/$realmId/households/$householdId/scheduled"
                  params={{ realmId, householdId }}
                  search={{ tab: "scheduled-transactions" }}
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
