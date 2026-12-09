import { createFileRoute } from "@tanstack/react-router";

import { GeneralPage } from "../../../../features/realm-settings/general-page";

export const Route = createFileRoute("/realms/$realmId/settings/general")({
  component: GeneralPage,
});
