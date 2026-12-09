import { act, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { createToastManager, Toaster } from "../components/toaster";
import { initI18n } from "./i18n";
import { createLeaveRealmSettings } from "./leave-realm-settings";

describe("leaving Realm settings", () => {
  beforeAll(async () => {
    await initI18n();
  });

  it("says once that the User is no longer an Operator, however many reads fail", () => {
    const toasts = createToastManager();
    const toRealm = vi.fn<(realmId: string) => void>();
    const leave = createLeaveRealmSettings({ toRealm, toasts });
    render(<Toaster manager={toasts}>{null}</Toaster>);

    act(() => {
      leave("realm-1");
      leave("realm-1");
      leave("realm-1");
    });

    expect(toRealm).toHaveBeenCalledWith("realm-1");
    expect(screen.getAllByText("You're no longer an Operator of this Realm.")).toHaveLength(1);
  });
});
