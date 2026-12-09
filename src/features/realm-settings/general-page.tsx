import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { useApi } from "../../api/context";
import { isOperatorRequired, isProblem } from "../../api/problem";
import { CopyField, useCopiedStatus } from "../../components/copy-field";
import { FormAlert } from "../../components/form-alert";
import { useInfoToast } from "../../components/toaster";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { useRealmId } from "../../lib/realm-id";
import { RealmSettingsPage } from "./realm-settings-page";

/**
 * Realm settings' General (realms spec, "Realm settings: General"): the
 * Realm's name, which an Operator changes (`changeRealm`), and its ID, to copy
 * for whoever runs the deployment.
 */
export function GeneralPage() {
  const { t } = useTranslation("realms");
  return (
    <RealmSettingsPage title={t("general.title")}>
      <Card>
        <CardContent>
          <RenameRealmForm />
        </CardContent>
      </Card>
      <Card>
        <CardContent>
          <RealmIdField />
        </CardContent>
      </Card>
    </RealmSettingsPage>
  );
}

function RenameRealmForm() {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const nameId = useId();
  const path = { params: { path: { realm_id: realmId } } };
  // The Realm's layout route has read it.
  const { data: realm } = api.useSuspenseQuery("get", "/realms/{realm_id}", path);

  const schema = z.object({
    // The backend trims, and answers a name of only spaces with `invalid-realm`.
    name: z.string().min(1, t("general.nameRequired")).max(200, t("general.nameTooLong")),
  });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { name: realm.name } });
  const change = api.useMutation("patch", "/realms/{realm_id}");

  const nameError = form.formState.errors.name?.message;

  return (
    <form
      noValidate
      onSubmit={(event) => {
        void form.handleSubmit(({ name }) => {
          change.mutate(
            { ...path, body: { name } },
            {
              onSuccess: (renamed) => {
                form.reset({ name: renamed.name });
                infoToast(t("general.renamed"));
                void queryClient.invalidateQueries({ queryKey: ["get", "/realms"] });
                void queryClient.invalidateQueries({
                  queryKey: ["get", "/realms/{realm_id}", path],
                });
              },
              onError: (error) => {
                if (isProblem(error) && error.type === "/problems/invalid-realm") {
                  form.setError(
                    "name",
                    { message: error.detail ?? error.title },
                    { shouldFocus: true },
                  );
                }
              },
            },
          );
        })(event);
      }}
    >
      <FieldGroup>
        {/* `invalid-realm` shows on the field; `operator-required` leaves Realm settings. */}
        {change.isError &&
          !(isProblem(change.error) && change.error.type === "/problems/invalid-realm") &&
          !isOperatorRequired(change.error) && <FormAlert error={change.error} />}
        <Field data-invalid={nameError !== undefined}>
          <FieldLabel htmlFor={nameId}>{t("general.name")}</FieldLabel>
          <Input
            id={nameId}
            autoComplete="off"
            aria-invalid={nameError !== undefined}
            aria-describedby={nameError === undefined ? undefined : `${nameId}-error`}
            {...form.register("name")}
          />
          {nameError !== undefined && <FieldError id={`${nameId}-error`}>{nameError}</FieldError>}
        </Field>
        <div>
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? t("general.saving") : t("general.save")}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

function RealmIdField() {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const [copied, announceCopied] = useCopiedStatus();
  return (
    <div className="grid gap-2">
      <CopyField
        label={t("general.realmId")}
        copyLabel={t("general.copyRealmId")}
        value={realmId}
        onCopied={announceCopied}
        description={t("general.realmIdHelp")}
      />
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {copied ? t("general.copied") : ""}
      </p>
    </div>
  );
}
