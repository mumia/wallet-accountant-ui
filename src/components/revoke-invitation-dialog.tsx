import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { errorStatus } from "../api/problem";
import type { components } from "../api/schema.gen";
import { errorText } from "./error-text";
import { FormAlert } from "./form-alert";
import type { InvitationScope } from "./invitation-scope";
import { useErrorToast } from "./toaster";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";

type Invitation = components["schemas"]["Invitation"];

/**
 * Asks before revoking an open Invitation (spec, "Revoke, Remove and Leave"),
 * to a Household or a Realm. A refusal shows in the dialog, except 404: the
 * Invitation was redeemed, revoked or expired since the list loaded, so the
 * dialog closes, a toast says so and the list is read again.
 */
export function RevokeInvitationDialog<Key extends QueryKey>({
  scope,
  invitation,
  onClose,
}: {
  scope: InvitationScope<Key>;
  /** The Invitation to revoke; none closes the dialog. */
  invitation: Invitation | undefined;
  onClose: () => void;
}) {
  const text = scope.text.revokeDialog;
  const { t: tCommon } = useTranslation();
  const queryClient = useQueryClient();
  const errorToast = useErrorToast();
  const revoke = useMutation({ mutationFn: scope.revoke });
  // The last one asked about stays shown while the dialog closes.
  const [shown, setShown] = useState(invitation);
  if (invitation !== undefined && invitation !== shown) {
    setShown(invitation);
  }

  const refreshList = () => queryClient.invalidateQueries({ queryKey: scope.list.queryKey });

  const confirm = (item: Invitation) => {
    revoke.mutate(item.invitation_id, {
      onSuccess: () => {
        void refreshList();
        onClose();
      },
      onError: (error) => {
        if (errorStatus(error) !== 404) {
          return;
        }
        revoke.reset();
        onClose();
        const { title, detail } = errorText(error, tCommon);
        errorToast(text.gone, detail === undefined ? title : `${title}: ${detail}`);
        void refreshList();
      },
    });
  };

  return (
    <AlertDialog
      open={invitation !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          // The next Invitation asked about starts without this one's refusal.
          revoke.reset();
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{text.title}</AlertDialogTitle>
          <AlertDialogDescription>{text.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {revoke.isError && errorStatus(revoke.error) !== 404 && <FormAlert error={revoke.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={revoke.isPending || shown === undefined}
            onClick={() => {
              if (shown !== undefined) {
                confirm(shown);
              }
            }}
          >
            {revoke.isPending ? text.revoking : text.confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
