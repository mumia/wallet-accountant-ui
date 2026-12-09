import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { CategoryPicker } from "../../components/category-picker";
import { FormAlert } from "../../components/form-alert";
import {
  refreshAfterRuleApplication,
  refreshAfterRuleWrite,
  type Rule,
} from "../../components/rules";
import { useInfoToast } from "../../components/toaster";
import { Button, buttonVariants } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { Checkbox } from "../../components/ui/checkbox";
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
import { Switch } from "../../components/ui/switch";
import { flattenCategories } from "../../lib/categories";
import type { NewRuleSearch } from "../../lib/search";
import {
  changesDefinition,
  enablesWithApply,
  fitsDirection,
  isPreviewStale,
  kindsFor,
  operators,
  previewRequest,
  problemFields,
  ruleChange,
  ruleCreation,
  ruleFormSchema,
  ruleFormValues,
  type Direction,
  type RuleFormValues,
} from "./rule-form-model";
import { prefilledRuleValues } from "./rule-prefill";
import { RulePreviewStep } from "./rule-preview-step";
import { useUndoRuleApplication } from "./undo-rule-application";
import { useRealmId } from "../../lib/realm-id";

const directions = ["", "IN", "OUT"] as const;

/** What the preview step shows: the definition previewed, read again on each generation. */
interface Preview {
  request: components["schemas"]["RulePreviewRequest"];
  generation: number;
  notice?: { count: number; expected: number };
}

/**
 * The Rule form, a full page (rules-and-suggestions spec, "The Rules page:
 * list and form", "Preview and apply"). A save that applies the Rule to past
 * Transactions (a new Rule with "Also recategorise past Transactions", a
 * change to the conditions or Category, an enable from the list with
 * `applyOnEnable`) previews first: the preview step takes the form's place
 * until Confirm or Back to edit.
 */
export function RuleForm({
  householdId,
  rule,
  applyOnEnable = false,
  prefill,
}: {
  householdId: string;
  rule?: Rule;
  applyOnEnable?: boolean;
  /** A new Rule's values from a row in To review. */
  prefill?: NewRuleSearch | undefined;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const infoToast = useInfoToast();
  const undo = useUndoRuleApplication(householdId);
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const id = useId();
  const fieldId = (name: string) => `${id}-${name}`;
  const errorId = (name: string) => `${id}-${name}-error`;

  const path = { params: { path: { realm_id: realmId, household_id: householdId } } };
  const { data: tree } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/categories",
    path,
  );
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/realms/{realm_id}/households/{household_id}/accounts",
    path,
  );
  const categories = useMemo(() => flattenCategories(tree.items), [tree]);
  const kindOf = (categoryId: string) =>
    categories.find((category) => category.id === categoryId)?.kind;

  const schema = useMemo(() => ruleFormSchema(t), [t]);
  // Enabling from the list opens on the preview of the Rule enabled.
  const enablingFromList = applyOnEnable && rule !== undefined && !rule.enabled;
  const [defaults] = useState(() => ({
    ...(rule === undefined && prefill !== undefined
      ? prefilledRuleValues(prefill, kindOf)
      : ruleFormValues(rule)),
    ...(enablingFromList ? { enabled: true } : {}),
  }));
  const form = useForm<RuleFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaults,
  });
  const { errors, isDirty } = form.formState;
  const values = useWatch({ control: form.control });
  const [preview, setPreview] = useState<Preview | undefined>(() =>
    enablingFromList
      ? {
          request: previewRequest(defaults, rule.category_id, rule.rule_id),
          generation: 0,
        }
      : undefined,
  );
  // Whether saving the form as it is now previews first.
  const current = { ...form.getValues(), ...values } as RuleFormValues;
  const previews =
    rule === undefined
      ? current.applyToPast
      : changesDefinition(rule, current) || enablesWithApply(rule, current, applyOnEnable);

  const create = api.useMutation("post", "/realms/{realm_id}/households/{household_id}/rules");
  const change = api.useMutation(
    "patch",
    "/realms/{realm_id}/households/{household_id}/rules/{rule_id}",
  );
  const write = rule === undefined ? create : change;

  // Saving leaves the page on purpose; anything else with unsaved changes asks first.
  const leaving = useRef(false);
  const blocker = useBlocker({
    shouldBlockFn: () => isDirty && !leaving.current,
    enableBeforeUnload: () => isDirty && !leaving.current,
    withResolver: true,
  });

  const backToList = async () => {
    leaving.current = true;
    await navigate({
      to: "/realms/$realmId/households/$householdId/rules",
      params: { realmId, householdId },
    });
  };

  /** The answer to a write sent with `count`, the count its preview gave, if it had one. */
  const options = (count?: number) => ({
    onSuccess: async ({ rule_application_id }: components["schemas"]["RuleWritten"]) => {
      await refreshAfterRuleWrite(queryClient, realmId, householdId);
      if (rule_application_id !== undefined) {
        await refreshAfterRuleApplication(queryClient, householdId);
        infoToast(t("form.saved", { count: count ?? 0 }), {
          label: t("form.undo"),
          onClick: () => void undo(rule_application_id),
        });
      }
      await backToList();
    },
    onError: (error: unknown) => {
      if (isPreviewStale(error)) {
        // Nothing was saved: preview again, never retry the write.
        setPreview(
          (shown) =>
            shown && {
              ...shown,
              generation: shown.generation + 1,
              notice: { count: error.count, expected: error.expected_count },
            },
        );
        return;
      }
      const shown = problemFields(error, form.getValues());
      if (shown !== undefined) {
        setPreview(undefined);
      }
      shown?.fields.forEach((field, index) => {
        form.setError(field, { message: shown.message }, { shouldFocus: index === 0 });
      });
    },
  });
  const unmapped =
    write.isError &&
    !isPreviewStale(write.error) &&
    problemFields(write.error, form.getValues()) === undefined
      ? write.error
      : undefined;

  /** Sends the form; `count`, from the preview step, applies the Rule to that many. */
  const send = async (submitted: RuleFormValues, count?: number) => {
    if (submitted.categoryId === null) {
      return;
    }
    if (rule !== undefined) {
      const body = ruleChange(rule, submitted, { applyOnEnable, appliedCount: count });
      if (body === undefined) {
        await backToList();
        return;
      }
      change.mutate(
        {
          params: { path: { realm_id: realmId, household_id: householdId, rule_id: rule.rule_id } },
          body,
        },
        options(count),
      );
    } else {
      create.mutate(
        { ...path, body: ruleCreation(submitted, submitted.categoryId, count) },
        options(count),
      );
    }
  };

  const submit = async (submitted: RuleFormValues) => {
    if (previews && submitted.categoryId !== null) {
      write.reset();
      setPreview({
        request: previewRequest(submitted, submitted.categoryId, rule?.rule_id),
        generation: 0,
      });
      return;
    }
    await send(submitted);
  };

  const describedBy = (name: string, error: unknown, hint?: string) =>
    [hint, error === undefined ? undefined : errorId(name)].filter(Boolean).join(" ") || undefined;

  return (
    <div className={`mx-auto grid gap-6 ${preview === undefined ? "max-w-2xl" : "max-w-5xl"}`}>
      <div className="grid gap-2">
        <Link
          to="/realms/$realmId/households/$householdId/rules"
          params={{ realmId, householdId }}
          className={buttonVariants({ variant: "link", className: "justify-self-start px-0" })}
        >
          <ChevronLeftIcon aria-hidden="true" />
          {t("form.back")}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {rule === undefined ? t("form.newTitle") : t("form.editTitle")}
        </h1>
      </div>
      {preview !== undefined && (
        <RulePreviewStep
          householdId={householdId}
          request={preview.request}
          generation={preview.generation}
          notice={preview.notice}
          confirming={write.isPending}
          error={unmapped}
          onConfirm={(count) => {
            void send(form.getValues(), count);
          }}
          onBack={() => {
            write.reset();
            setPreview(undefined);
          }}
        />
      )}
      <Card hidden={preview !== undefined}>
        <CardContent>
          <form
            noValidate
            onSubmit={(event) => {
              void form.handleSubmit(submit)(event);
            }}
          >
            <FieldGroup>
              {unmapped !== undefined && preview === undefined && <FormAlert error={unmapped} />}
              <Field data-invalid={errors.name !== undefined}>
                <FieldLabel htmlFor={fieldId("name")}>{t("form.name")}</FieldLabel>
                <Input
                  id={fieldId("name")}
                  autoComplete="off"
                  aria-invalid={errors.name !== undefined}
                  aria-describedby={describedBy("name", errors.name)}
                  {...form.register("name")}
                />
                {errors.name !== undefined && (
                  <FieldError id={errorId("name")}>{errors.name.message}</FieldError>
                )}
              </Field>

              <FieldSet
                data-invalid={errors.conditions?.message !== undefined}
                aria-describedby={describedBy(
                  "conditions",
                  errors.conditions?.message,
                  fieldId("conditions-hint"),
                )}
              >
                <FieldLegend>{t("form.conditions")}</FieldLegend>
                <FieldDescription id={fieldId("conditions-hint")}>
                  {t("form.conditionsHint")}
                </FieldDescription>
                {errors.conditions?.message !== undefined && (
                  <FieldError id={errorId("conditions")}>{errors.conditions.message}</FieldError>
                )}
                {(["party", "description"] as const).map((key) => {
                  const valueError = errors.conditions?.[key]?.value;
                  const label = t(`form.${key}`);
                  return (
                    <Field key={key} data-invalid={valueError !== undefined}>
                      <FieldLabel htmlFor={fieldId(key)}>{label}</FieldLabel>
                      <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
                        <NativeSelect
                          id={fieldId(key)}
                          className="w-full text-foreground"
                          {...form.register(`conditions.${key}.operator`)}
                        >
                          <NativeSelectOption value="">{t("form.anyText")}</NativeSelectOption>
                          {operators.map((operator) => (
                            <NativeSelectOption key={operator} value={operator}>
                              {t(`summary.operators.${operator}`)}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                        {values.conditions?.[key]?.operator !== "" && (
                          <Input
                            autoComplete="off"
                            aria-label={t("form.value", { field: label })}
                            aria-invalid={valueError !== undefined}
                            aria-describedby={describedBy(`${key}-value`, valueError)}
                            {...form.register(`conditions.${key}.value`)}
                          />
                        )}
                      </div>
                      {valueError !== undefined && (
                        <FieldError id={errorId(`${key}-value`)}>{valueError.message}</FieldError>
                      )}
                    </Field>
                  );
                })}
                <Field data-invalid={errors.accountId !== undefined}>
                  <FieldLabel htmlFor={fieldId("account")}>{t("form.account")}</FieldLabel>
                  <NativeSelect
                    id={fieldId("account")}
                    className="w-full text-foreground"
                    aria-invalid={errors.accountId !== undefined}
                    aria-describedby={describedBy("account", errors.accountId)}
                    {...form.register("accountId")}
                  >
                    <NativeSelectOption value="">{t("form.anyAccount")}</NativeSelectOption>
                    {accounts.items.map((account) => (
                      <NativeSelectOption key={account.account_id} value={account.account_id}>
                        {account.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {errors.accountId !== undefined && (
                    <FieldError id={errorId("account")}>{errors.accountId.message}</FieldError>
                  )}
                </Field>
                <Controller
                  control={form.control}
                  name="direction"
                  render={({ field }) => (
                    <Field data-invalid={errors.direction !== undefined}>
                      <p id={fieldId("direction")} className="text-sm font-medium">
                        {t("form.direction")}
                      </p>
                      <RadioGroup
                        aria-labelledby={fieldId("direction")}
                        aria-describedby={describedBy("direction", errors.direction)}
                        value={field.value}
                        onValueChange={(next: Direction) => {
                          field.onChange(next);
                          // A Category the new direction doesn't take is cleared.
                          const categoryId = form.getValues("categoryId");
                          const kind = categoryId === null ? undefined : kindOf(categoryId);
                          if (kind !== undefined && !fitsDirection(kind, next)) {
                            form.setValue("categoryId", null, { shouldDirty: true });
                          }
                        }}
                        className="grid-cols-3"
                      >
                        {directions.map((option) => (
                          <Label
                            key={option}
                            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal"
                          >
                            <RadioGroupItem value={option} />
                            {t(`form.directions.${option === "" ? "EITHER" : option}`)}
                          </Label>
                        ))}
                      </RadioGroup>
                      {errors.direction !== undefined && (
                        <FieldError id={errorId("direction")}>
                          {errors.direction.message}
                        </FieldError>
                      )}
                    </Field>
                  )}
                />
              </FieldSet>

              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <Field data-invalid={errors.categoryId !== undefined}>
                    <FieldLabel id={`${fieldId("category")}-label`} htmlFor={fieldId("category")}>
                      {t("form.category")}
                    </FieldLabel>
                    <CategoryPicker
                      id={fieldId("category")}
                      label={{ id: `${fieldId("category")}-label` }}
                      categories={tree.items}
                      value={field.value}
                      onValueChange={field.onChange}
                      kinds={kindsFor(values.direction ?? "")}
                      includeUncategorised={false}
                      onBlur={field.onBlur}
                      name={field.name}
                      inputRef={field.ref}
                      aria-invalid={errors.categoryId !== undefined}
                      aria-describedby={describedBy(
                        "category",
                        errors.categoryId,
                        fieldId("category-hint"),
                      )}
                    />
                    <FieldDescription id={fieldId("category-hint")}>
                      {t("form.categoryHint")}
                    </FieldDescription>
                    {errors.categoryId !== undefined && (
                      <FieldError id={errorId("category")}>{errors.categoryId.message}</FieldError>
                    )}
                  </Field>
                )}
              />

              <Controller
                control={form.control}
                name="enabled"
                render={({ field }) => (
                  <Field>
                    <Label className="flex cursor-pointer items-center gap-3">
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        aria-describedby={fieldId("enabled-hint")}
                      />
                      {t("form.enabled")}
                    </Label>
                    <FieldDescription id={fieldId("enabled-hint")}>
                      {t("form.enabledHint")}
                    </FieldDescription>
                  </Field>
                )}
              />

              {rule === undefined && (
                <Controller
                  control={form.control}
                  name="applyToPast"
                  render={({ field }) => (
                    <Field>
                      <Label className="flex cursor-pointer items-center gap-3">
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          aria-describedby={fieldId("apply-hint")}
                        />
                        {t("form.applyToPast")}
                      </Label>
                      <FieldDescription id={fieldId("apply-hint")}>
                        {t("form.applyToPastHint")}
                      </FieldDescription>
                    </Field>
                  )}
                />
              )}

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={write.isPending}>
                  {rule === undefined
                    ? previews
                      ? t("form.preview")
                      : t("form.create")
                    : previews
                      ? t("form.previewChanges")
                      : t("form.save")}
                </Button>
                <Link
                  to="/realms/$realmId/households/$householdId/rules"
                  params={{ realmId, householdId }}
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
