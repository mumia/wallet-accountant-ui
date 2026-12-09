import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";

import type { components } from "../api/schema.gen";
import { invitationLink } from "../lib/invitation-link";
import { CopyField, useCopiedStatus } from "./copy-field";
import { FormAlert } from "./form-alert";
import { dateAndTime } from "./invitation-dates";
import type { InvitationScope, InvitationText } from "./invitation-scope";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { FieldGroup } from "./ui/field";

type IssuedInvitation = components["schemas"]["IssuedInvitation"];

/**
 * Invite someone (spec, "Invite dialog"), to a Household or a Realm: step 1
 * asks before issuing an Invitation, saying what it admits to; step 2 shows its
 * link and code, the only time the code is ever shown. Closing the dialog
 * refreshes the open Invitations. The request goes through the client's write
 * middleware, so it carries an Idempotency-Key and a retry gets the same code.
 */
export function InviteDialog<Key extends QueryKey>({
  scope,
  open,
  onOpenChange,
}: {
  scope: InvitationScope<Key>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const text = scope.text.inviteDialog;
  const queryClient = useQueryClient();
  const refreshList = () => queryClient.invalidateQueries({ queryKey: scope.list.queryKey });
  // Refreshes the list itself too, in case the dialog closed while it was issuing.
  const create = useMutation({
    mutationFn: scope.issue,
    onSuccess: () => {
      void refreshList();
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          void refreshList();
        }
        onOpenChange(next);
      }}
      onOpenChangeComplete={(next) => {
        // Once closed, the next opening starts again at step 1.
        if (!next) {
          create.reset();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>
            {create.data === undefined
              ? text.description
              : text.warning(dateAndTime(create.data.expires_at))}
          </DialogDescription>
        </DialogHeader>
        {create.data === undefined ? (
          <>
            {create.isError && <FormAlert error={create.error} />}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{text.cancel}</DialogClose>
              <Button
                disabled={create.isPending}
                onClick={() => {
                  create.mutate();
                }}
              >
                {create.isPending ? text.creating : text.create}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <IssuedCode invitation={create.data} text={scope.text} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Step 2: the Invitation link and the bare code, each with a copy button. */
function IssuedCode({ invitation, text }: { invitation: IssuedInvitation; text: InvitationText }) {
  const [copied, announceCopied] = useCopiedStatus();

  return (
    <>
      <FieldGroup>
        <CopyField
          label={text.inviteDialog.link}
          copyLabel={text.inviteDialog.copyLink}
          value={invitationLink(window.location.origin, invitation.code)}
          onCopied={announceCopied}
        />
        <CopyField
          label={text.inviteDialog.code}
          copyLabel={text.inviteDialog.copyCode}
          value={invitation.code}
          onCopied={announceCopied}
        />
      </FieldGroup>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {copied ? text.inviteDialog.copied : ""}
      </p>
      <DialogFooter>
        <DialogClose render={<Button />}>{text.inviteDialog.done}</DialogClose>
      </DialogFooter>
    </>
  );
}
