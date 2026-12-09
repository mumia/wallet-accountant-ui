import { createFileRoute, notFound } from "@tanstack/react-router";

import { ConnectionEditor } from "../../../../../../../../features/connections/connection-editor";
import { connectionEditorSearch } from "../../../../../../../../lib/search";
import { redirectCashAccount } from "../../../../../../../../lib/account-query";

export const Route = createFileRoute(
  "/realms/$realmId/households/$householdId/accounts/$accountId/connections/$connectionId",
)({
  // A cash Account has no statements: it goes to its Transactions.
  validateSearch: connectionEditorSearch,
  beforeLoad: ({ context, params }) => redirectCashAccount(context, params),
  loader: async ({
    context: { api, queryClient },
    params: { realmId, householdId, accountId, connectionId },
  }) => {
    const connections = await queryClient.query(
      api.queryOptions(
        "get",
        "/realms/{realm_id}/households/{household_id}/accounts/{account_id}/connections",
        {
          params: { path: { realm_id: realmId, household_id: householdId, account_id: accountId } },
        },
      ),
    );
    if (!connections.items.some(({ connection_id }) => connection_id === connectionId)) {
      throw notFound();
    }
    // Whether it has Statement imports decides the "future imports only" note.
    await queryClient.query(
      api.queryOptions(
        "get",
        "/realms/{realm_id}/households/{household_id}/connections/{connection_id}/statement-imports",
        {
          params: {
            path: { realm_id: realmId, household_id: householdId, connection_id: connectionId },
          },
        },
      ),
    );
  },
  component: function EditConnection() {
    const { householdId, accountId, connectionId } = Route.useParams();
    const { from } = Route.useSearch();
    return (
      // Another Connection starts the form over.
      <ConnectionEditor
        key={connectionId}
        householdId={householdId}
        accountId={accountId}
        connectionId={connectionId}
        from={from}
      />
    );
  },
});
