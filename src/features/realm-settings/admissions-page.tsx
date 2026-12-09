import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { isOperatorRequired } from "../../api/problem";
import type { components } from "../../api/schema.gen";
import { FormAlert } from "../../components/form-alert";
import { useMe } from "../../components/me";
import { useInfoToast } from "../../components/toaster";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { useRealmId } from "../../lib/realm-id";
import { pollRealmNotificationsSoon } from "../../lib/realm-notifications";
import { admissionActions } from "./admission-actions";
import { admissionsQuery } from "./admissions-query";
import { DemoteSelfDialog } from "./demote-self-dialog";
import { RealmSettingsPage } from "./realm-settings-page";
import { RevokeAdmissionDialog } from "./revoke-admission-dialog";

type Admission = components["schemas"]["Admission"];

/** When they were admitted, as a date in the User's locale: "May 2, 2026". */
function admittedOn(dateTime: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(dateTime));
}

/**
 * Realm settings' Admissions (realms spec, "Realm settings: Admissions"):
 * everyone admitted to the Realm, oldest first as served, Operators marked and
 * your own row too, with what an Operator may do to each (`admissionActions`).
 */
export function AdmissionsPage() {
  const realmId = useRealmId();
  const { t } = useTranslation("realms");
  const { api } = useApi();
  const queryClient = useQueryClient();
  const infoToast = useInfoToast();
  const me = useMe();
  const hintId = useId();
  // The route's loader has read both.
  const { data: admissions } = api.useSuspenseQuery("get", "/realms/{realm_id}/admissions", {
    params: { path: { realm_id: realmId } },
  });
  const { data: realm } = api.useSuspenseQuery("get", "/realms/{realm_id}", {
    params: { path: { realm_id: realmId } },
  });
  const promote = api.useMutation("put", "/realms/{realm_id}/operators/{user_id}");
  const demote = api.useMutation("delete", "/realms/{realm_id}/operators/{user_id}");
  const [failure, setFailure] = useState<unknown>();
  const [demotingSelf, setDemotingSelf] = useState(false);
  const [revoking, setRevoking] = useState<Admission>();

  const operators = admissions.items.filter(({ is_operator }) => is_operator).length;
  const nameOf = (admission: Admission) => admission.display_name ?? t("admissions.noName");
  const named = (action: string, admission: Admission) =>
    t("admissions.named", { action, member: nameOf(admission) });
  const refetch = () =>
    queryClient.invalidateQueries({ queryKey: admissionsQuery(api, realmId).queryKey });

  /** Make Operator, or Remove as Operator for someone else: no question asked. */
  const change = (mutation: typeof promote | typeof demote, admission: Admission, done: string) => {
    setFailure(undefined);
    mutation
      .mutateAsync({ params: { path: { realm_id: realmId, user_id: admission.user_id } } })
      .then(() => {
        infoToast(done);
        pollRealmNotificationsSoon(queryClient, realmId);
      })
      .catch((error: unknown) => {
        // `operator-required` leaves Realm settings (`handleApiError`).
        if (!isOperatorRequired(error)) {
          setFailure(error);
        }
      })
      .finally(() => {
        void refetch();
      });
  };

  return (
    <RealmSettingsPage title={t("admissions.title")}>
      {/* The safety net: a refusal the row's state didn't foresee (`last-operator`, …). */}
      {failure !== undefined && <FormAlert error={failure} />}
      <Card className="py-0">
        <CardContent className="px-0">
          <Table aria-label={t("admissions.title")}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">{t("admissions.columns.name")}</TableHead>
                <TableHead>{t("admissions.columns.admitted")}</TableHead>
                <TableHead className="pr-4">
                  <span className="sr-only">{t("admissions.columns.actions")}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {admissions.items.map((admission) => {
                const isYou = admission.user_id === me?.user_id;
                const actions = admissionActions(admission, { isYou, operators });
                const demoteHint = `${hintId}-${admission.user_id}-demote`;
                const revokeHint = `${hintId}-${admission.user_id}-revoke`;
                return (
                  <TableRow key={admission.user_id}>
                    <TableCell className="pl-4 whitespace-normal">
                      {admission.display_name ?? (
                        <span className="text-muted-foreground">{t("admissions.noName")}</span>
                      )}
                      {isYou && ` ${t("admissions.you")}`}
                      {admission.is_operator && (
                        <span className="ml-2 rounded-md border px-1.5 text-xs text-muted-foreground">
                          {t("admissions.operator")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{admittedOn(admission.admitted_at)}</TableCell>
                    <TableCell className="pr-4 whitespace-normal">
                      {/* Until `GET /me` answers, your own row isn't known. */}
                      {me !== undefined && (
                        <>
                          <div className="flex flex-wrap justify-end gap-2">
                            {actions.promote.offered && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={promote.isPending}
                                aria-label={named(t("admissions.promote"), admission)}
                                onClick={() => {
                                  change(
                                    promote,
                                    admission,
                                    t("admissions.promoted", { member: nameOf(admission) }),
                                  );
                                }}
                              >
                                {t("admissions.promote")}
                              </Button>
                            )}
                            {actions.demote.offered && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={actions.demote.disabled !== undefined || demote.isPending}
                                aria-label={named(t("admissions.demote"), admission)}
                                aria-describedby={
                                  actions.demote.disabled === undefined ? undefined : demoteHint
                                }
                                onClick={() => {
                                  if (actions.demote.offered && actions.demote.confirmSelf) {
                                    setDemotingSelf(true);
                                  } else {
                                    change(
                                      demote,
                                      admission,
                                      t("admissions.demoted", { member: nameOf(admission) }),
                                    );
                                  }
                                }}
                              >
                                {t("admissions.demote")}
                              </Button>
                            )}
                            {actions.revoke.offered && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={actions.revoke.disabled !== undefined}
                                aria-label={named(t("admissions.revoke"), admission)}
                                aria-describedby={
                                  actions.revoke.disabled === undefined ? undefined : revokeHint
                                }
                                onClick={() => {
                                  setRevoking(admission);
                                }}
                              >
                                {t("admissions.revoke")}
                              </Button>
                            )}
                          </div>
                          {actions.demote.offered && actions.demote.disabled !== undefined && (
                            <p
                              id={demoteHint}
                              className="mt-1 text-right text-sm text-muted-foreground"
                            >
                              {t("admissions.lastOperator")}
                            </p>
                          )}
                          {actions.revoke.offered && actions.revoke.disabled !== undefined && (
                            <p
                              id={revokeHint}
                              className="mt-1 text-right text-sm text-muted-foreground"
                            >
                              {t("admissions.operatorFirst")}
                            </p>
                          )}
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {me !== undefined && (
        <DemoteSelfDialog
          realmName={realm.name}
          userId={me.user_id}
          open={demotingSelf}
          onOpenChange={setDemotingSelf}
        />
      )}
      <RevokeAdmissionDialog
        realmName={realm.name}
        admission={revoking}
        memberName={revoking === undefined ? "" : nameOf(revoking)}
        onClose={() => {
          setRevoking(undefined);
        }}
      />
    </RealmSettingsPage>
  );
}
