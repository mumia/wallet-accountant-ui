import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { AuthContext, type AuthContextProps } from "react-oidc-context";
import { beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../api/client";
import { ApiContext } from "../../api/context";
import { initI18n } from "../../app/i18n";
import { neighbourRealm } from "../../mocks/db";
import { mockDb, server } from "../../test/server";
import { RegisterPage } from "./register-page";

const auth = { user: { profile: { sub: "sam" } } } as unknown as AuthContextProps;

/** /register for someone signed in but not a User yet; returns the router to see where they land. */
function renderRegister() {
  const api = createApi({ baseUrl: "/api" });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <RegisterPage /> }),
    history: createMemoryHistory({ initialEntries: ["/register"] }),
  });
  render(
    <AuthContext value={auth}>
      <ApiContext value={api}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ApiContext>
    </AuthContext>,
  );
  return router;
}

describe("RegisterPage", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("lands where the code leads even when reading the User again fails", async () => {
    mockDb.reset("new-user");
    server.use(
      http.get("*/api/me", () =>
        HttpResponse.json(
          { type: "about:blank", title: "Internal Server Error", status: 500 },
          { status: 500 },
        ),
      ),
    );
    const user = userEvent.setup();
    const router = renderRegister();

    await user.type(await screen.findByRole("textbox", { name: "Invitation code" }), "REALM-2026");
    await user.type(screen.getByRole("textbox", { name: "Display name" }), "Sam");
    await user.click(screen.getByRole("button", { name: "Redeem" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/realms/${neighbourRealm.id}`);
    });
  });

  it("stops asking to name the Realm once the code changes from a bootstrap code", async () => {
    mockDb.reset("new-user");
    const user = userEvent.setup();
    const router = renderRegister();
    const code = await screen.findByRole("textbox", { name: "Invitation code" });

    await user.type(code, "BOOTSTRAP-2026");
    await user.type(screen.getByRole("textbox", { name: "Display name" }), "Sam");
    await user.click(screen.getByRole("button", { name: "Redeem" }));
    await user.type(await screen.findByRole("textbox", { name: "Name your Realm" }), "Typo");

    await user.clear(code);
    await user.type(code, "REALM-2026");
    expect(screen.queryByRole("textbox", { name: "Name your Realm" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Redeem" }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/realms/${neighbourRealm.id}`);
    });
  });
});
