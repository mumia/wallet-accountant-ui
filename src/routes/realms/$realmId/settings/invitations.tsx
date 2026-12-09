import { createFileRoute } from "@tanstack/react-router";

import { InvitationsPage } from "../../../../features/realm-settings/invitations-page";

export const Route = createFileRoute("/realms/$realmId/settings/invitations")({
  component: InvitationsPage,
});
