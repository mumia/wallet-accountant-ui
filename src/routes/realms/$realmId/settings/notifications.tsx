import { createFileRoute } from "@tanstack/react-router";

import { NotificationsPage } from "../../../../features/realm-settings/notifications-page";

export const Route = createFileRoute("/realms/$realmId/settings/notifications")({
  component: NotificationsPage,
});
