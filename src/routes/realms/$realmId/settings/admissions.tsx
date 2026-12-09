import { createFileRoute } from "@tanstack/react-router";

import { SectionPlaceholder } from "../../../../features/realm-settings/section-placeholder";

// Ticket 07 replaces the placeholder with Admissions.
export const Route = createFileRoute("/realms/$realmId/settings/admissions")({
  component: function Admissions() {
    return <SectionPlaceholder section="admissions" />;
  },
});
