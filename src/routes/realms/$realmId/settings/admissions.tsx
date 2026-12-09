import { createFileRoute, redirect } from "@tanstack/react-router";

import { errorStatus, isOperatorRequired } from "../../../../api/problem";
import { AdmissionsPage } from "../../../../features/realm-settings/admissions-page";
import { admissionsQuery } from "../../../../features/realm-settings/admissions-query";
import { NotAMemberError } from "../../../../features/shell/not-a-member";

export const Route = createFileRoute("/realms/$realmId/settings/admissions")({
  loader: async ({ context: { api, queryClient }, params: { realmId } }) => {
    // Marks your own row, and offers its actions.
    queryClient.query(api.queryOptions("get", "/me")).catch(() => undefined);
    try {
      await queryClient.query(admissionsQuery(api, realmId));
    } catch (error) {
      // No longer an Operator: `handleApiError` says so; this leaves at once.
      if (isOperatorRequired(error)) {
        throw redirect({ to: "/realms/$realmId", params: { realmId }, replace: true });
      }
      if (errorStatus(error) === 404) {
        throw new NotAMemberError(realmId);
      }
      throw error;
    }
  },
  component: AdmissionsPage,
});
