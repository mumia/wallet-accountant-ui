import { createFileRoute, redirect } from "@tanstack/react-router";

// Realm settings opens on General.
export const Route = createFileRoute("/realms/$realmId/settings/")({
  beforeLoad: ({ params: { realmId } }) => {
    throw redirect({ to: "/realms/$realmId/settings/general", params: { realmId }, replace: true });
  },
});
