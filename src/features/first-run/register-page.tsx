import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { InfoIcon } from "lucide-react";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useAuth } from "react-oidc-context";
import { z } from "zod";

import { useApi } from "../../api/context";
import { errorStatus } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { FormAlert } from "../../components/form-alert";
import { Alert, AlertDescription } from "../../components/ui/alert";
import { Button } from "../../components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { displayNameSchema } from "../../lib/display-name";
import { FirstRunCard } from "./first-run-card";
import { isRealmNameProblem, RealmNameField, useRealmNameStep } from "./realm-name-step";
import { landAfterRedemption } from "./redemption-destination";

type Redemption = components["schemas"]["Redemption"];

/**
 * Redeem an Invitation (spec, "First run"): for someone signed in who isn't a
 * User yet. `invitationCode` comes from an Invitation link and only prefills.
 * `noAdmission`: the User lost their last Admission and was sent here (realms
 * spec, "Losing your place").
 */
export function RegisterPage({
  invitationCode,
  noAdmission = false,
}: {
  invitationCode?: string | undefined;
  noAdmission?: boolean;
}) {
  const { t } = useTranslation("firstRun");
  const { t: tCommon } = useTranslation();
  const auth = useAuth();
  const { api } = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const codeId = useId();
  const nameId = useId();
  const realmName = useRealmNameStep();

  const schema = z.object({
    invitationCode: z
      .string()
      .trim()
      .min(1, t("register.codeRequired"))
      .max(256, t("register.codeTooLong")),
    displayName: displayNameSchema({
      required: tCommon("displayName.required"),
      tooLong: tCommon("displayName.tooLong"),
    }),
    realmName: realmName.schema,
  });
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { invitationCode: invitationCode ?? "", displayName: "", realmName: "" },
  });
  const redeem = api.useMutation("post", "/registrations");

  // Redeemed: the response no longer carries the User, so `getMe` is read
  // again; where the code leads is now the last location. A failed read
  // doesn't keep them here: the page they land on reads it again.
  const land = async (redemption: Redemption) => {
    const destination = landAfterRedemption(redemption);
    await Promise.all([
      queryClient.query({ ...api.queryOptions("get", "/me"), staleTime: 0 }).catch(() => undefined),
      queryClient.invalidateQueries({ queryKey: ["get", "/realms"] }),
      queryClient.invalidateQueries({ queryKey: ["get", "/realms/{realm_id}/households"] }),
    ]);
    await navigate({ ...destination, replace: true });
  };
  // Already a User (409): a User redeems an Invitation at /join.
  const goJoin = (code: string) =>
    navigate({ to: "/join", search: { invitation_code: code }, replace: true });

  const profile = auth.user?.profile;
  const identity = profile?.email ?? profile?.preferred_username ?? profile?.sub ?? "";
  const codeError = form.formState.errors.invitationCode?.message;
  const nameError = form.formState.errors.displayName?.message;
  const failure =
    redeem.isError && errorStatus(redeem.error) !== 409 && !isRealmNameProblem(redeem.error)
      ? redeem.error
      : undefined;

  return (
    <FirstRunCard title={t("register.title")} description={t("register.signedInAs", { identity })}>
      <form
        noValidate
        onSubmit={(event) => {
          void form.handleSubmit(({ invitationCode: code, displayName, realmName: name }) => {
            redeem.mutate(
              {
                body: {
                  invitation_code: code,
                  display_name: displayName,
                  ...realmName.body(name),
                },
              },
              {
                onSuccess: (redemption) => void land(redemption),
                onError: (error) => {
                  if (realmName.handle(error, form)) {
                    return;
                  }
                  if (errorStatus(error) === 409) {
                    void goJoin(code);
                  }
                },
              },
            );
          })(event);
        }}
      >
        <FieldGroup>
          {noAdmission && (
            <Alert>
              <InfoIcon aria-hidden="true" />
              <AlertDescription>{t("register.noAdmission")}</AlertDescription>
            </Alert>
          )}
          {failure !== undefined && <FormAlert error={failure} />}
          <Field data-invalid={codeError !== undefined}>
            <FieldLabel htmlFor={codeId}>{t("register.code")}</FieldLabel>
            <Input
              id={codeId}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={codeError !== undefined}
              aria-describedby={codeError === undefined ? undefined : `${codeId}-error`}
              {...form.register("invitationCode", {
                onChange: () => {
                  realmName.codeChanged(form);
                },
              })}
            />
            {codeError !== undefined && <FieldError id={`${codeId}-error`}>{codeError}</FieldError>}
          </Field>
          <Field data-invalid={nameError !== undefined}>
            <FieldLabel htmlFor={nameId}>{tCommon("displayName.label")}</FieldLabel>
            <Input
              id={nameId}
              autoComplete="nickname"
              aria-invalid={nameError !== undefined}
              aria-describedby={nameError === undefined ? undefined : `${nameId}-error`}
              {...form.register("displayName")}
            />
            {nameError !== undefined && <FieldError id={`${nameId}-error`}>{nameError}</FieldError>}
          </Field>
          {realmName.asked && <RealmNameField form={form} />}
          <Button type="submit" disabled={redeem.isPending}>
            {redeem.isPending ? t("register.redeeming") : t("register.redeem")}
          </Button>
        </FieldGroup>
      </form>
    </FirstRunCard>
  );
}
