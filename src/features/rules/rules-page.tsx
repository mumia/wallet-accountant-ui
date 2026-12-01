import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { EllipsisIcon, PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { unwrap } from "../../api/unwrap";
import { errorText } from "../../components/error-text";
import { refreshAfterRuleWrite, useRules, type Rule } from "../../components/rules";
import { useErrorToast } from "../../components/toaster";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { Switch } from "../../components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/table";
import { flattenCategories } from "../../lib/categories";
import { ConditionsText } from "./conditions-text";
import { DeleteRuleDialog } from "./delete-rule-dialog";

/**
 * The Household's Rules (rules-and-suggestions spec, "The Rules page: list and
 * form"): by name, with their conditions, Category and an Enabled switch, and
 * Edit and Delete in each row's menu. The Applications tab joins it in ticket 06.
 */
export function RulesPage({ householdId }: { householdId: string }) {
  const { t } = useTranslation("rules");
  const { api } = useApi();
  const rules = useRules(householdId);
  const path = { params: { path: { household_id: householdId } } };
  // The route's loader has read both; the accounts come with the shell.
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
  const accountNames = useMemo(
    () => new Map(accounts.items.map(({ account_id, name }) => [account_id, name])),
    [accounts],
  );
  const [deleting, setDeleting] = useState<Rule>();

  return (
    <div className="mx-auto grid max-w-5xl gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <Link
          to="/households/$householdId/rules/new"
          params={{ householdId }}
          className={buttonVariants({ variant: "outline" })}
        >
          <PlusIcon aria-hidden="true" />
          {t("newRule")}
        </Link>
      </div>
      <p className="text-muted-foreground">{t("intro")}</p>
      {rules.length === 0 ? (
        <Card>
          <CardContent>
            <p>{t("empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <Card className="py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{t("columns.name")}</TableHead>
                  <TableHead>{t("columns.conditions")}</TableHead>
                  <TableHead>{t("columns.category")}</TableHead>
                  <TableHead>{t("columns.enabled")}</TableHead>
                  <TableHead className="pr-4">
                    <span className="sr-only">{t("columns.actions")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rules.map((rule) => (
                  <TableRow key={rule.rule_id}>
                    <TableCell className="pl-4 font-medium whitespace-normal">
                      {rule.name}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <ConditionsText
                        conditions={rule.conditions}
                        accountName={(id) => accountNames.get(id)}
                      />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {categoryPaths.get(rule.category_id) ?? t("deletedCategory")}
                    </TableCell>
                    <TableCell>
                      <EnabledSwitch householdId={householdId} rule={rule} />
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <RuleMenu
                        householdId={householdId}
                        rule={rule}
                        onDelete={() => {
                          setDeleting(rule);
                        }}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      <DeleteRuleDialog
        householdId={householdId}
        rule={deleting}
        onClose={() => {
          setDeleting(undefined);
        }}
      />
    </div>
  );
}

/**
 * Disables the Rule at once. Enabling asks first whether to also
 * recategorise past Transactions: Enable only enables at once, Preview goes
 * to the Rule's page on the preview of enabling it. A failure says so in a
 * toast.
 */
function EnabledSwitch({ householdId, rule }: { householdId: string; rule: Rule }) {
  const { t } = useTranslation("rules");
  const { t: tCommon } = useTranslation();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const { fetchClient } = useApi();
  const queryClient = useQueryClient();
  const errorToast = useErrorToast();
  const toggle = useMutation({
    mutationFn: async (enabled: boolean) =>
      unwrap(
        await fetchClient.PATCH("/households/{household_id}/rules/{rule_id}", {
          params: { path: { household_id: householdId, rule_id: rule.rule_id } },
          body: { enabled },
        }),
      ),
    onError: (error) => {
      const { title, detail } = errorText(error, tCommon);
      errorToast(
        t("toggleFailed", { name: rule.name }),
        detail === undefined ? title : `${title}: ${detail}`,
      );
    },
    onSettled: () => refreshAfterRuleWrite(queryClient, householdId),
  });

  return (
    <>
      <Switch
        aria-label={t("enabledSwitch", { name: rule.name })}
        checked={toggle.isPending ? toggle.variables : rule.enabled}
        disabled={toggle.isPending}
        onCheckedChange={(enabled) => {
          if (enabled && !rule.enabled) {
            setAsking(true);
          } else {
            toggle.mutate(enabled);
          }
        }}
      />
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("enableDialog.title")}</DialogTitle>
            <DialogDescription>
              {t("enableDialog.description", { name: rule.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAsking(false);
                toggle.mutate(true);
              }}
            >
              {t("enableDialog.enableOnly")}
            </Button>
            <Button
              onClick={() => {
                setAsking(false);
                void navigate({
                  to: "/households/$householdId/rules/$ruleId",
                  params: { householdId, ruleId: rule.rule_id },
                  search: { enable: true },
                });
              }}
            >
              {t("enableDialog.preview")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RuleMenu({
  householdId,
  rule,
  onDelete,
}: {
  householdId: string;
  rule: Rule;
  onDelete: () => void;
}) {
  const { t } = useTranslation("rules");
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={t("actions", { name: rule.name })} />
        }
      >
        <EllipsisIcon aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onClick={() => {
            void navigate({
              to: "/households/$householdId/rules/$ruleId",
              params: { householdId, ruleId: rule.rule_id },
            });
          }}
        >
          {t("edit")}
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          {t("delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
