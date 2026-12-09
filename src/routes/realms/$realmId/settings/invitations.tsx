import { createFileRoute } from "@tanstack/react-router";

import { SectionPlaceholder } from "../../../../features/realm-settings/section-placeholder";

// Ticket 08 replaces the placeholder with Realm Invitations.
export const Route = createFileRoute("/realms/$realmId/settings/invitations")({
  component: function Invitations() {
    return <SectionPlaceholder section="invitations" />;
  },
});
