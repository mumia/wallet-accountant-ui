import { createFileRoute } from "@tanstack/react-router";

import { SectionPlaceholder } from "../../../../features/realm-settings/section-placeholder";

// Ticket 09 replaces the placeholder with Realm Notifications.
export const Route = createFileRoute("/realms/$realmId/settings/notifications")({
  component: function Notifications() {
    return <SectionPlaceholder section="notifications" />;
  },
});
