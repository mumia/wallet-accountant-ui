import { useQuery, type QueryKey } from "@tanstack/react-query";
import { CircleAlertIcon } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";

import type { components } from "../api/schema.gen";
import { useErrorText } from "./error-text";
import { dateAndTime } from "./invitation-dates";
import type { InvitationScope } from "./invitation-scope";
import { InviteDialog } from "./invite-dialog";
import { useMe } from "./me";
import { RevokeInvitationDialog } from "./revoke-invitation-dialog";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Skeleton } from "./ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

type Invitation = components["schemas"]["Invitation"];

/**
 * Open Invitations (spec, "Members screen"), to a Household or a Realm: who
 * issued each and when it expires, never its code, with Revoke… on each row
 * and Invite someone. The backend leaves expired ones out, so the list is
 * shown as served and kept fresh by refetching.
 */
export function OpenInvitations<Key extends QueryKey>({ scope }: { scope: InvitationScope<Key> }) {
  const { text } = scope;
  const invitations = useQuery(scope.list);
  const me = useMe();
  const [inviting, setInviting] = useState(false);
  const [revoking, setRevoking] = useState<Invitation>();
  const titleId = useId();

  const issuer = ({ issued_by }: Invitation) =>
    issued_by.user_id === me?.user_id ? text.you : (issued_by.display_name ?? text.noName);

  return (
    <section aria-labelledby={titleId} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={titleId} className="text-lg font-semibold tracking-tight">
          {text.title}
        </h2>
        <Button
          onClick={() => {
            setInviting(true);
          }}
        >
          {text.invite}
        </Button>
      </div>
      {invitations.isError ? (
        <LoadFailed
          error={invitations.error}
          onRetry={() => {
            void invitations.refetch();
          }}
        />
      ) : invitations.data === undefined ? (
        <Skeleton className="h-24" />
      ) : invitations.data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{text.empty}</p>
      ) : (
        <Card className="py-0">
          <CardContent className="px-0">
            <Table aria-labelledby={titleId}>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">{text.columns.issuedBy}</TableHead>
                  <TableHead>{text.columns.issued}</TableHead>
                  <TableHead>{text.columns.expires}</TableHead>
                  <TableHead className="pr-4">
                    <span className="sr-only">{text.columns.actions}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.data.items.map((invitation) => {
                  const name = issuer(invitation);
                  const isNamed =
                    invitation.issued_by.user_id === me?.user_id ||
                    invitation.issued_by.display_name !== undefined;
                  return (
                    <TableRow key={invitation.invitation_id}>
                      <TableCell className="pl-4 whitespace-normal">
                        {isNamed ? name : <span className="text-muted-foreground">{name}</span>}
                      </TableCell>
                      <TableCell>{dateAndTime(invitation.issued_at)}</TableCell>
                      <TableCell>{dateAndTime(invitation.expires_at)}</TableCell>
                      <TableCell className="pr-4 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setRevoking(invitation);
                          }}
                        >
                          {text.revoke}
                          <span className="sr-only">
                            {" "}
                            {text.revokeFor(name, dateAndTime(invitation.issued_at))}
                          </span>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      <InviteDialog scope={scope} open={inviting} onOpenChange={setInviting} />
      <RevokeInvitationDialog
        scope={scope}
        invitation={revoking}
        onClose={() => {
          setRevoking(undefined);
        }}
      />
    </section>
  );
}

function LoadFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const { title, detail } = useErrorText(error);
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      {detail !== undefined && <AlertDescription>{detail}</AlertDescription>}
      <AlertAction>
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t("errors.tryAgain")}
        </Button>
      </AlertAction>
    </Alert>
  );
}
