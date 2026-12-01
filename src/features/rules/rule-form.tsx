import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import { ChevronLeftIcon } from "lucide-react";
import { useId, useMemo, useRef } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { CategoryPicker } from "../../components/category-picker";
import { FormAlert } from "../../components/form-alert";
import { rulesKey, type Rule } from "../../components/rules";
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
import { Switch } from "../../components/ui/switch";
import { flattenCategories } from "../../lib/categories";
import { ConditionsText } from "./conditions-text";
import {
  fitsDirection,
  kindsFor,
  operators,
  problemFields,
  ruleChange,
  ruleCreation,
  ruleFormSchema,
  ruleFormValues,
  type Direction,
  type RuleFormValues,
} from "./rule-form-model";

const directions = ["", "IN", "OUT"] as const;

/**
 * The Rule form, a full page (rules-and-suggestions spec, "The Rules page:
 * list and form"). A new Rule takes every field. An existing one can be
 * renamed, enabled and disabled; its conditions and Category show read-only
 * until changing them, which applies the Rule to past Transactions, comes
 * with ticket 05.
 */
export function RuleForm({ householdId, rule }: { householdId: string; rule?: Rule }) {
  const { t } = useTranslation("rules");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const id = useId();
  const fieldId = (name: string) => `${id}-${name}`;
  const errorId = (name: string) => `${id}-${name}-error`;

  const path = { params: { path: { household_id: householdId } } };
  const { data: tree } = api.useSuspenseQuery("get", "/households/{household_id}/categories", path);
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/households/{household_id}/accounts",
    path,
  );
  const categories = useMemo(() => flattenCategories(tree.items), [tree]);
  const kindOf = (categoryId: string) =>
    categories.find((category) => category.id === categoryId)?.kind;

  const schema = useMemo(() => ruleFormSchema(t), [t]);
  const form = useForm<RuleFormValues>({
    resolver: zodResolver(schema),
    defaultValues: ruleFormValues(rule),
  });
  const { errors, isDirty } = form.formState;
  const values = useWatch({ control: form.control });

  const create = api.useMutation("post", "/households/{household_id}/rules");
  const change = api.useMutation("patch", "/households/{household_id}/rules/{rule_id}");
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
    await navigate({ to: "/households/$householdId/rules", params: { householdId } });
  };

  const options = {
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: rulesKey(householdId) });
      await backToList();
    },
    onError: (error: unknown) => {
      const shown = problemFields(error, form.getValues());
      shown?.fields.forEach((field, index) => {
        form.setError(field, { message: shown.message }, { shouldFocus: index === 0 });
      });
    },
  };
  const unmapped =
    write.isError && problemFields(write.error, form.getValues()) === undefined
      ? write.error
      : undefined;

  const submit = async (submitted: RuleFormValues) => {
    if (rule !== undefined) {
      const body = ruleChange(rule, submitted);
      if (body === undefined) {
        await backToList();
        return;
      }
      change.mutate(
        { params: { path: { household_id: householdId, rule_id: rule.rule_id } }, body },
        options,
      );
    } else if (submitted.categoryId !== null) {
      create.mutate({ ...path, body: ruleCreation(submitted, submitted.categoryId) }, options);
    }
  };

  const describedBy = (name: string, error: unknown, hint?: string) =>
    [hint, error === undefined ? undefined : errorId(name)].filter(Boolean).join(" ") || undefined;

  const accountName = (accountId: string) =>
    accounts.items.find((account) => account.account_id === accountId)?.name;
  const categoryPath = (categoryId: string) =>
    categories.find((category) => category.id === categoryId)?.path.join(" › ") ??
    t("deletedCategory");

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div className="grid gap-2">
        <Link
          to="/households/$householdId/rules"
          params={{ householdId }}
          className={buttonVariants({ variant: "link", className: "justify-self-start px-0" })}
        >
          <ChevronLeftIcon aria-hidden="true" />
          {t("form.back")}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          {rule === undefined ? t("form.newTitle") : t("form.editTitle")}
        </h1>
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

              {rule === undefined ? (
                <>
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
                      <FieldError id={errorId("conditions")}>
                        {errors.conditions.message}
                      </FieldError>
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
                            <FieldError id={errorId(`${key}-value`)}>
                              {valueError.message}
                            </FieldError>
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
                        <FieldLabel
                          id={`${fieldId("category")}-label`}
                          htmlFor={fieldId("category")}
                        >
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
                          <FieldError id={errorId("category")}>
                            {errors.categoryId.message}
                          </FieldError>
                        )}
                      </Field>
                    )}
                  />
                </>
              ) : (
                <div className="grid gap-3 text-sm">
                  <dl className="grid gap-3">
                    <div className="grid gap-1">
                      <dt className="font-medium">{t("form.conditions")}</dt>
                      <dd>
                        <ConditionsText conditions={rule.conditions} accountName={accountName} />
                      </dd>
                    </div>
                    <div className="grid gap-1">
                      <dt className="font-medium">{t("form.category")}</dt>
                      <dd>{categoryPath(rule.category_id)}</dd>
                    </div>
                  </dl>
                  <p className="text-muted-foreground">{t("form.readOnly")}</p>
                </div>
              )}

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

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={write.isPending}>
                  {rule === undefined ? t("form.create") : t("form.save")}
                </Button>
                <Link
                  to="/households/$householdId/rules"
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
