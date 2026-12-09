import { useEffect, useId, useState } from "react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { isProblem } from "../../api/problem";
import { Field, FieldDescription, FieldError, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";

type RealmNameValues = FieldValues & { realmName: string };

/**
 * Name your Realm (realms spec, "Redeeming codes"), shared by `/register` and
 * `/join`: hidden until a redemption answers 422 `realm-name-required` (a
 * bootstrap code), then a required field, focused, that every resubmission
 * sends as `realm_name`. The code stays as typed; changing it hides the field
 * again, emptied, as the new code may not found a Realm. A 422 `invalid-realm`
 * shows on the field.
 */
export function useRealmNameStep() {
  const { t } = useTranslation("firstRun");
  const [asked, setAsked] = useState(false);

  return {
    asked,
    /** The `realmName` schema: anything until asked; then 1–200 characters, the backend trims. */
    schema: asked
      ? z.string().min(1, t("realmName.required")).max(200, t("realmName.tooLong"))
      : z.string(),
    /** `realm_name` for the request body, once asked. */
    body: (realmName: string) => (asked ? { realm_name: realmName } : {}),
    /** Forgets the step when the code changes: no field, no `realm_name`. */
    codeChanged: <Values extends RealmNameValues>(form: UseFormReturn<Values>): void => {
      if (!asked) {
        return;
      }
      setAsked(false);
      form.resetField("realmName" as Path<Values>);
    },
    /** Takes the problems that belong to this step; true when it took `error`. */
    handle: <Values extends RealmNameValues>(
      error: unknown,
      form: UseFormReturn<Values>,
    ): boolean => {
      if (!isProblem(error)) {
        return false;
      }
      if (error.type === "/problems/realm-name-required") {
        setAsked(true);
        return true;
      }
      if (error.type === "/problems/invalid-realm") {
        form.setError(
          "realmName" as Path<Values>,
          { message: error.detail ?? error.title },
          { shouldFocus: true },
        );
        return true;
      }
      return false;
    },
  };
}

/** Whether `error` is one of the problems `useRealmNameStep` shows on its field, not in an alert. */
export function isRealmNameProblem(error: unknown): boolean {
  return (
    isProblem(error) &&
    (error.type === "/problems/realm-name-required" || error.type === "/problems/invalid-realm")
  );
}

/** The Name your Realm field, focused when it appears. */
export function RealmNameField<Values extends RealmNameValues>({
  form,
}: {
  form: UseFormReturn<Values>;
}) {
  const { t } = useTranslation("firstRun");
  const id = useId();
  const field = "realmName" as Path<Values>;
  const error = form.formState.errors.realmName?.message;
  const message = typeof error === "string" ? error : undefined;
  useEffect(() => {
    form.setFocus(field);
  }, [form, field]);
  return (
    <Field data-invalid={message !== undefined}>
      <FieldLabel htmlFor={id}>{t("realmName.label")}</FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        aria-invalid={message !== undefined}
        aria-describedby={message === undefined ? `${id}-help` : `${id}-help ${id}-error`}
        {...form.register(field)}
      />
      <FieldDescription id={`${id}-help`}>{t("realmName.explanation")}</FieldDescription>
      {message !== undefined && <FieldError id={`${id}-error`}>{message}</FieldError>}
    </Field>
  );
}
