import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import type { components } from "../../api/schema.gen";
import { unwrap } from "../../api/unwrap";
import { FormAlert } from "../../components/form-alert";
import { mediumDate } from "../../components/row-label";
import { useRules } from "../../components/rules";
import { Alert, AlertDescription } from "../../components/ui/alert";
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
import { flattenCategories } from "../../lib/categories";
import { formatMoney } from "../../lib/money";

type RulePreviewRequest = components["schemas"]["RulePreviewRequest"];
type CategorySource = components["schemas"]["CategorySource"];

const pageSize = 50;

/**
 * The preview step on the Rule's page (rules-and-suggestions spec, "Preview
 * and apply"): the past Transactions saving the Rule will recategorise, a
 * page at a time, and Confirm, which sends the count it shows. `generation`
 * reads it again from the start; `notice` says why (a stale preview).
 */
export function RulePreviewStep({
  householdId,
  request,
  generation,
  notice,
  confirming,
  error,
  onConfirm,
  onBack,
}: {
  householdId: string;
  request: RulePreviewRequest;
  generation: number;
  notice?: { count: number; expected: number } | undefined;
  confirming: boolean;
  /** Why the last Confirm failed, when the form can't show it on a field. */
  error?: unknown;
  onConfirm: (count: number) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation("rules");
  const { api, fetchClient } = useApi();
  const rules = useRules(householdId);
  const path = { params: { path: { household_id: householdId } } };
  const { data: tree } = api.useSuspenseQuery("get", "/households/{household_id}/categories", path);
  const { data: accounts } = api.useSuspenseQuery(
    "get",
    "/households/{household_id}/accounts",
    path,
  );
  const categoryPaths = useMemo(
    () => new Map(flattenCategories(tree.items).map(({ id, path }) => [id, path.join(" › ")])),
    [tree],
  );
  const categoryPath = (id: string) => categoryPaths.get(id) ?? t("deletedCategory");
  const ruleNames = (ids: readonly string[]) =>
    ids
      .map((id) => rules.find(({ rule_id }) => rule_id === id)?.name ?? t("preview.deletedRule"))
      .join(", ");
  const sourceLabel = (source: CategorySource | undefined) => {
    switch (source?.kind) {
      case "RULE":
        return t("preview.source.rule", { names: ruleNames(source.rule_ids ?? []) });
      case "LEARNED":
        return t("preview.source.learned");
      default:
        return undefined;
    }
  };

  const query = useInfiniteQuery({
    queryKey: ["rule-preview", householdId, request, generation],
    queryFn: async ({ pageParam }) =>
      unwrap(
        await fetchClient.POST("/households/{household_id}/rule-previews", {
          params: {
            path: { household_id: householdId },
            query: { limit: pageSize, ...(pageParam === undefined ? {} : { cursor: pageParam }) },
          },
          body: request,
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor,
    // A preview is read for this step only, never shared or kept.
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });

  const heading = useRef<HTMLHeadingElement>(null);
  const count = query.data?.pages[0]?.count;
  useEffect(() => {
    if (count !== undefined) {
      heading.current?.focus();
    }
  }, [count, generation]);

  if (query.isPending) {
    return (
      <p role="status" className="text-muted-foreground">
        {t("preview.loading")}
      </p>
    );
  }
  if (query.isError) {
    return (
      <div className="grid gap-4">
        <FormAlert error={query.error} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void query.refetch()}>{t("preview.retry")}</Button>
          <Button variant="outline" onClick={onBack}>
            {t("preview.back")}
          </Button>
        </div>
      </div>
    );
  }

  const total = query.data.pages[0]?.count ?? 0;
  const items = query.data.pages.flatMap((page) => page.items);
  const accountName = (id: string) =>
    accounts.items.find(({ account_id }) => account_id === id)?.name ?? t("summary.deletedAccount");

  return (
    <section className="grid gap-4" aria-labelledby="rule-preview-heading">
      <h2
        id="rule-preview-heading"
        ref={heading}
        tabIndex={-1}
        className="text-xl font-semibold tracking-tight outline-none"
      >
        {total === 0 ? t("preview.none") : t("preview.heading", { count: total })}
      </h2>
      {notice !== undefined && (
        <Alert>
          <AlertDescription>
            {t("preview.stale", { count: notice.count, expected: notice.expected })}
          </AlertDescription>
        </Alert>
      )}
      {error !== undefined && <FormAlert error={error} />}
      {items.length > 0 && (
        <Card className="py-0">
          <CardContent className="px-0">
            {/* Wider than the page on a narrow screen: a region that takes focus,
                so it scrolls by keyboard too. */}
            <Table
              containerProps={{
                role: "region",
                "aria-labelledby": "rule-preview-heading",
                tabIndex: 0,
                className:
                  "rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              }}
            >
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{t("preview.columns.bookingDate")}</TableHead>
                  <TableHead>{t("preview.columns.account")}</TableHead>
                  <TableHead>{t("preview.columns.otherParty")}</TableHead>
                  <TableHead className="text-right">{t("preview.columns.amount")}</TableHead>
                  <TableHead>{t("preview.columns.now")}</TableHead>
                  <TableHead className="pr-4">{t("preview.columns.becomes")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => {
                  const source = sourceLabel(item.current_source);
                  return (
                    <TableRow key={item.imported_transaction_id}>
                      <TableCell className="pl-4 align-top">
                        {mediumDate(item.booking_date)}
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        {accountName(item.account_id)}
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <div className="grid min-w-40">
                          <span className="font-medium">{item.party ?? item.description}</span>
                          {item.party !== undefined && (
                            <span className="text-xs text-muted-foreground">
                              {item.description}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">
                        {formatMoney(item.amount)}
                      </TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <div className="grid min-w-40">
                          <span>{categoryPath(item.current_category_id)}</span>
                          {source !== undefined && (
                            <span className="text-xs text-muted-foreground">{source}</span>
                          )}
                          {item.overlapping_rule_ids.length > 0 && (
                            <span className="text-xs text-muted-foreground">
                              {t("preview.alsoMatchedBy", {
                                names: ruleNames(item.overlapping_rule_ids),
                              })}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="pr-4 align-top whitespace-normal">
                        {categoryPath(item.new_category_id)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      {query.hasNextPage && (
        <div>
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {query.isFetchingNextPage ? t("preview.loadingMore") : t("preview.loadMore")}
          </Button>
        </div>
      )}
      {items.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("preview.showing", { shown: items.length, count: total })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={confirming || query.isRefetching}
          onClick={() => {
            onConfirm(total);
          }}
        >
          {total === 0 ? t("form.save") : t("preview.confirm")}
        </Button>
        <Button variant="outline" disabled={confirming} onClick={onBack}>
          {t("preview.back")}
        </Button>
      </div>
    </section>
  );
}
