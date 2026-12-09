import i18next from "i18next";

import type { ToastManager } from "../components/toaster";

/**
 * `ApiErrorActions.leaveRealmSettings` (src/app/api-errors.ts): goes to the
 * Realm with `toRealm` and says the User is no longer its Operator. Every
 * Operator-only read in Realm settings fails at once, so the toast has one id:
 * while it shows, the others update it rather than stack.
 */
export function createLeaveRealmSettings({
  toRealm,
  toasts,
}: {
  toRealm: (realmId: string) => void;
  toasts: ToastManager;
}): (realmId: string) => void {
  return (realmId) => {
    toRealm(realmId);
    toasts.add({
      id: "no-longer-operator",
      title: i18next.t("realms:settings.noLongerOperator"),
      timeout: 8000,
    });
  };
}
