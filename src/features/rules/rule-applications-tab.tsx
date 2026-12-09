import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { useRuleApplications, type RuleApplication } from "../../components/rules";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { NativeSelect, NativeSelectOption } from "../../components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { dateTime, useMemberNames, useRuleLabels } from "./rule-labels";
import { RulesArea } from "./rules-area";
import { UndoRuleApplicationDialog } from "./undo-rule-application";
import { useRealmId } from "../../lib/realm-id";

/**
 * The Rules page's Applications tab (rules-and-suggestions spec,
 * "Applications and Undo"): every Rule application, newest first, with who
 * applied it and when, how many Transactions it recategorised, whether it
 * was undone, and Undo while it isn't. `ruleId` (`?rule_id=`) keeps only one
 * Rule's; the filter offers every Rule with an application, deleted ones too.
 */
export function RuleApplicationsTab({
  householdId,
  ruleId,
}: {
  householdId: string;
  ruleId: string | undefined;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const navigate = useNavigate();
  const filterId = useId();
  const applications = useRuleApplications(householdId);
  const labels = useRuleLabels(householdId);
  const memberName = useMemberNames(householdId);
  const [undoing, setUndoing] = useState<string>();

  const filterOptions = ruleOptions(applications, labels, (date) =>
    t("applications.deletedRuleOn", { date }),
  );
  const shown =
    ruleId === undefined ? applications : applications.filter(({ rule_id }) => rule_id === ruleId);

  return (
    <RulesArea householdId={householdId}>
      <p className="text-muted-foreground">{t("applications.intro")}</p>
      {applications.length === 0 ? (
        <Card>
          <CardContent>
            <p>{t("applications.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid max-w-sm gap-2">
            <label htmlFor={filterId} className="text-sm font-medium">
              {t("applications.filter")}
            </label>
            <NativeSelect
              id={filterId}
              value={ruleId ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                void navigate({
                  to: "/realms/$realmId/households/$householdId/rules/applications",
                  params: { realmId, householdId },
                  search: value === "" ? {} : { rule_id: value },
                });
              }}
            >
              <NativeSelectOption value="">{t("applications.allRules")}</NativeSelectOption>
              {filterOptions.map(({ id, label }) => (
                <NativeSelectOption key={id} value={id}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {shown.length === 0 ? (
            <Card>
              <CardContent>
                <p>{t("applications.noneForRule")}</p>
              </CardContent>
            </Card>
          ) : (
            <Card className="py-0">
              <CardContent className="px-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">{t("applications.columns.rule")}</TableHead>
                      <TableHead>{t("applications.columns.applied")}</TableHead>
                      <TableHead className="text-right">
                        {t("applications.columns.transactions")}
                      </TableHead>
                      <TableHead>{t("applications.columns.status")}</TableHead>
                      <TableHead className="pr-4">
                        <span className="sr-only">{t("applications.columns.actions")}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((application) => {
                      const rule = labels.ruleName(application.rule_id);
                      const applied = dateTime(application.applied_at);
                      return (
                        <TableRow key={application.rule_application_id} className="align-top">
                          <TableCell className="pl-4 whitespace-normal">
                            <Link
                              to="/realms/$realmId/households/$householdId/rules/applications/$ruleApplicationId"
                              params={{
                                realmId,
                                householdId,
                                ruleApplicationId: application.rule_application_id,
                              }}
                              className="font-medium underline-offset-4 hover:underline"
                            >
                              {rule}
                            </Link>
                          </TableCell>
                          <TableCell>
                            <div className="grid">
                              <span>{applied}</span>
                              <span className="text-xs text-muted-foreground">
                                {t("applications.by", {
                                  member: memberName(application.applied_by),
                                })}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {application.count}
                          </TableCell>
                          <TableCell>
                            <Status application={application} memberName={memberName} />
                          </TableCell>
                          <TableCell className="pr-4 text-right">
                            {application.undone_at === undefined && (
                              <Button
                                variant="outline"
                                size="sm"
                                aria-label={t("applications.undoFor", { rule, date: applied })}
                                onClick={() => {
                                  setUndoing(application.rule_application_id);
                                }}
                              >
                                {t("applications.undo")}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
      <UndoRuleApplicationDialog
        householdId={householdId}
        applicationId={undoing}
        onClose={() => {
          setUndoing(undefined);
        }}
      />
    </RulesArea>
  );
}

/** "Applied", or "Undone {date}" and by whom. */
function Status({
  application,
  memberName,
}: {
  application: RuleApplication;
  memberName: (userId: string) => string;
}) {
  const { t } = useTranslation("rules");
  if (application.undone_at === undefined) {
    return <span>{t("applications.applied")}</span>;
  }
  return (
    <div className="grid">
      <span>{t("applications.undoneOn", { date: dateTime(application.undone_at) })}</span>
      {application.undone_by !== undefined && (
        <span className="text-xs text-muted-foreground">
          {t("applications.by", { member: memberName(application.undone_by) })}
        </span>
      )}
    </div>
  );
}

/**
 * The filter's Rules: each Rule with an application, live ones by name,
 * then deleted ones, each named "a deleted Rule" with its latest
 * application's date so two can be told apart.
 */
function ruleOptions(
  applications: RuleApplication[],
  labels: { ruleName: (id: string) => string; isLive: (id: string) => boolean },
  deletedOn: (date: string) => string,
): { id: string; label: string }[] {
  // Newest first, so the first one seen of a Rule is its latest.
  const latest = new Map<string, string>();
  for (const { rule_id, applied_at } of applications) {
    if (!latest.has(rule_id)) {
      latest.set(rule_id, applied_at);
    }
  }
  const ids = [...latest.keys()];
  const live = ids
    .filter(labels.isLive)
    .map((id) => ({ id, label: labels.ruleName(id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const deleted = ids
    .filter((id) => !labels.isLive(id))
    .map((id) => ({ id, label: deletedOn(dateTime(latest.get(id) ?? "")) }));
  return [...live, ...deleted];
}
