import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { AuthProvider } from "react-oidc-context";

import { createApi } from "../api/client";
import { ApiContext } from "../api/context";
import { Toaster, createToastManager } from "../components/toaster";
import { handleApiError } from "./api-errors";
import type { Config } from "./config";
import { createLeaveRealmSettings } from "./leave-realm-settings";
import { createQueryClient } from "./query-client";
import { createAppRouter } from "./router";
import { createSession, returnPath } from "./session";
import { SessionEndedDialog, SignInGate } from "./sign-in";

/** The app for a signed-in User, wired from /config.json. */
export function App({ config }: { config: Config }) {
  const [wiring] = useState(() => {
    const session = createSession(config);
    const api = createApi({ baseUrl: config.apiBaseUrl, auth: session.apiAuth });
    const toasts = createToastManager();
    const leaveRealmSettings = createLeaveRealmSettings({
      toRealm: (realmId) =>
        void router.navigate({ to: "/realms/$realmId", params: { realmId }, replace: true }),
      toasts,
    });
    // App-wide failures need the router, which needs the query client.
    const queryClient = createQueryClient({
      onApiError: (error) => {
        handleApiError(error, {
          pathname: () => router.latestLocation.pathname,
          toRegister: () =>
            void router.navigate({
              to: "/register",
              search: { reason: "no-admission" },
              replace: true,
            }),
          refreshRealms: () => {
            void queryClient.invalidateQueries({ queryKey: ["get", "/realms"] });
            void queryClient.invalidateQueries({ queryKey: ["get", "/realms/{realm_id}"] });
          },
          leaveRealmSettings,
        });
      },
    });
    const router = createAppRouter({ api: api.api, fetchClient: api.fetchClient, queryClient });
    return { session, api, queryClient, router, toasts };
  });

  return (
    <AuthProvider
      userManager={wiring.session.userManager}
      onSigninCallback={(user) => {
        // Leave /auth/callback for the page the User started from.
        void wiring.router.navigate({ href: returnPath(user?.state), replace: true });
      }}
    >
      <SignInGate>
        <ApiContext value={wiring.api}>
          <QueryClientProvider client={wiring.queryClient}>
            <Toaster manager={wiring.toasts}>
              <RouterProvider router={wiring.router} />
            </Toaster>
          </QueryClientProvider>
        </ApiContext>
        <SessionEndedDialog signal={wiring.session.sessionEnded} />
      </SignInGate>
    </AuthProvider>
  );
}
