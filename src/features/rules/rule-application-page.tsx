import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { ChevronLeftIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { unwrap } from "../../api/unwrap";
import { FormAlert } from "../../components/form-alert";
import { mediumDate } from "../../components/row-label";
import { NotFound } from "../../components/not-found";
import { useRuleApplications, type RuleApplication } from "../../components/rules";
import { Button } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { Skeleton } from "../../components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { formatMoney } from "../../lib/money";
import { useImportedRowsById } from "./application-rows";
import { dateTime, isSkipped, useMemberNames, useRuleLabels } from "./rule-labels";
import { UndoRuleApplicationDialog } from "./undo-rule-application";
import { useRealmId } from "../../lib/realm-id";

const pageSize = 50;

/**
 * A Rule application's page (rules-and-suggestions spec, "Applications and
 * Undo"): which Rule, who applied it and when, whether it was undone, Undo
 * while it isn't, and each Transaction it recategorised: what its Category
 * was (and why), what it became, and what the undo did with it.
 */
export function RuleApplicationPage({
  householdId,
  applicationId,
}: {
  householdId: string;
  applicationId: string;
}) {
  // The route's loader found it among them; an undo reads them again.
  const application = useRuleApplications(householdId).find(
    ({ rule_application_id }) => rule_application_id === applicationId,
  );
  return application === undefined ? (
    <NotFound />
  ) : (
    <ApplicationItems householdId={householdId} application={application} />
  );
}

function ApplicationItems({
  householdId,
  application,
}: {
  householdId: string;
  application: RuleApplication;
}) {
  const realmId = useRealmId();
  const { t } = useTranslation("rules");
  const { fetchClient } = useApi();
  const labels = useRuleLabels(householdId);
  const memberName = useMemberNames(householdId);
  const rows = useImportedRowsById(householdId);
  const [undoing, setUndoing] = useState(false);
  const applicationId = application.rule_application_id;

  const items = useInfiniteQuery({
    queryKey: [
      "get",
      "/realms/{realm_id}/households/{household_id}/rule-applications/{rule_application_id}/items",
      {
        params: {
          path: {
            realm_id: realmId,
            household_id: householdId,
            rule_application_id: applicationId,
          },
        },
      },
      "pages",
    ],
    queryFn: async ({ pageParam }) =>
      unwrap(
        await fetchClient.GET(
          "/realms/{realm_id}/households/{household_id}/rule-applications/{rule_application_id}/items",
          {
            params: {
              path: {
                realm_id: realmId,
                household_id: householdId,
                rule_application_id: applicationId,
              },
              query: {
                limit: pageSize,
                ...(pageParam === undefined ? {} : { cursor: pageParam }),
              },
            },
          },
        ),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor,
  });

  const rule = labels.ruleName(application.rule_id);
  const listed = items.data?.pages.flatMap((page) => page.items) ?? [];
  const unknown = t("applications.items.unknown");
  /** A cell read from the item's row: a placeholder while the rows load. */
  const fromRow = (text: string | undefined) =>
    rows.isPending ? <Skeleton className="h-4 w-16" /> : (text ?? unknown);

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <Link
        to="/realms/$realmId/households/$householdId/rules/applications"
        params={{ realmId, householdId }}
        className="inline-flex items-center gap-1 justify-self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeftIcon aria-hidden="true" className="size-4" />
        {t("applications.back")}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("applications.heading", { rule, date: dateTime(application.applied_at) })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("applications.summary", {
              member: memberName(application.applied_by),
              count: application.count,
            })}
          </p>
          {application.undone_at !== undefined && (
            <p className="text-sm text-muted-foreground">
              {t("applications.undoneBy", {
                date: dateTime(application.undone_at),
                member:
                  application.undone_by === undefined
                    ? t("formerMember")
                    : memberName(application.undone_by),
              })}
            </p>
          )}
        </div>
        {application.undone_at === undefined && (
          <Button
            variant="outline"
            onClick={() => {
              setUndoing(true);
            }}
          >
            {t("applications.undo")}
          </Button>
        )}
      </header>

      <section aria-labelledby="rule-application-items" className="grid gap-3">
        <h2 id="rule-application-items" className="text-lg font-semibold tracking-tight">
          {t("applications.items.title")}
        </h2>
        {items.isPending ? (
          <p role="status" className="text-muted-foreground">
            {t("applications.items.loading")}
          </p>
        ) : items.isError ? (
          <FormAlert error={items.error} />
        ) : (
          <>
            {rows.isError && <FormAlert error={rows.error} />}
            <Card className="py-0">
              <CardContent className="px-0">
                {/* Wider than the page on a narrow screen: a region that takes focus,
                    so it scrolls by keyboard too. */}
                <Table
                  containerProps={{
                    role: "region",
                    "aria-labelledby": "rule-application-items",
                    tabIndex: 0,
                    className:
                      "rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  }}
                >
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">
                        {t("applications.items.columns.bookingDate")}
                      </TableHead>
                      <TableHead>{t("applications.items.columns.otherParty")}</TableHead>
                      <TableHead className="text-right">
                        {t("applications.items.columns.amount")}
                      </TableHead>
                      <TableHead>{t("applications.items.columns.was")}</TableHead>
                      <TableHead>{t("applications.items.columns.became")}</TableHead>
                      <TableHead className="pr-4">
                        {t("applications.items.columns.outcome")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {listed.map((item) => {
                      const row = rows.data?.get(item.imported_transaction_id);
                      const source = labels.sourceLabel(item.previous_source);
                      return (
                        <TableRow key={item.imported_transaction_id} className="align-top">
                          <TableCell className="pl-4">
                            {fromRow(row && mediumDate(row.booking_date))}
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            {fromRow(row && (row.party ?? row.description))}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fromRow(row && formatMoney(row.amount))}
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            <div className="grid min-w-36">
                              <span>{labels.categoryPath(item.previous_category_id)}</span>
                              {source !== undefined && (
                                <span className="text-xs text-muted-foreground">{source}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            {labels.categoryPath(item.applied_category_id)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "pr-4 whitespace-normal",
                              isSkipped(item.outcome) && "font-medium",
                            )}
                          >
                            {labels.outcome(item.outcome)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            {items.hasNextPage && (
              <div>
                <Button
                  variant="outline"
                  disabled={items.isFetchingNextPage}
                  onClick={() => void items.fetchNextPage()}
                >
                  {items.isFetchingNextPage
                    ? t("applications.items.loadingMore")
                    : t("applications.items.loadMore")}
                </Button>
              </div>
            )}
            {(items.hasNextPage || listed.length < application.count) && (
              <p role="status" className="text-sm text-muted-foreground">
                {t("applications.items.showing", {
                  shown: listed.length,
                  count: application.count,
                })}
              </p>
            )}
          </>
        )}
      </section>
      <UndoRuleApplicationDialog
        householdId={householdId}
        applicationId={undoing ? applicationId : undefined}
        onClose={() => {
          setUndoing(false);
        }}
      />
    </div>
  );
}
