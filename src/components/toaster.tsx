import { Toast } from "@base-ui/react/toast";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "./ui/button";

/**
 * The app's toasts (spec, "Talking to the API": a one-click action's failure),
 * on Base UI Toast, whose viewport is an F6 landmark. Toasts stay at the
 * default (polite) priority: a high-priority one puts `aria-hidden` on a
 * focusable element (Base UI #5659).
 */
export function Toaster({ children, manager }: { children: ReactNode; manager?: ToastManager }) {
  return (
    <Toast.Provider {...(manager === undefined ? {} : { toastManager: manager })}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className="fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

/** Adds toasts from outside React, such as the app-wide API error handler (src/app/app.tsx). */
export type ToastManager = ReturnType<typeof Toast.createToastManager>;

/** A manager for `Toaster`'s `manager`, whose `add` shows a toast from anywhere. */
export const createToastManager = (): ToastManager => Toast.createToastManager();

/** A way on from a toast, as a button. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** What a toast carries beyond Base UI's own: a second action after the first. */
interface ToastData {
  second?: ToastAction;
}

function ToastList() {
  const { t } = useTranslation();
  const { toasts, close } = Toast.useToastManager<ToastData>();
  return toasts.map((toast) => (
    <Toast.Root
      key={toast.id}
      toast={toast}
      className="relative grid gap-1 rounded-lg border bg-popover p-3 pr-10 text-sm text-popover-foreground shadow-md"
    >
      <Toast.Title className="font-medium" />
      <Toast.Description className="text-muted-foreground" />
      <div className="mt-1 flex flex-wrap gap-2 empty:hidden">
        <Toast.Action render={<Button variant="outline" size="sm" />} />
        {toast.data?.second !== undefined && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              toast.data?.second?.onClick();
              close(toast.id);
            }}
          >
            {toast.data.second.label}
          </Button>
        )}
      </div>
      <Toast.Close
        render={<Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" />}
        aria-label={t("dialog.close")}
      >
        <XIcon aria-hidden="true" />
      </Toast.Close>
    </Toast.Root>
  ));
}

/** Shows a failure that stays until the User closes it, so it can be read at any pace. */
export function useErrorToast(): (title: string, description?: string) => void {
  const { add } = Toast.useToastManager();
  return (title, description) => {
    add({ title, ...(description === undefined ? {} : { description }), timeout: 0 });
  };
}

/**
 * Says something went through, with an optional way on ("View in
 * Transactions"). It goes after 8 s, paused while hovered or focused (F6);
 * what it offers is always available elsewhere too.
 */
export function useInfoToast(): (
  title: string,
  action?: ToastAction,
  description?: string,
  second?: ToastAction,
) => void {
  const { add } = Toast.useToastManager<ToastData>();
  return (title, action, description, second) => {
    add({
      title,
      ...(description === undefined ? {} : { description }),
      timeout: 8000,
      ...(action === undefined
        ? {}
        : { actionProps: { children: action.label, onClick: action.onClick } }),
      ...(second === undefined ? {} : { data: { second } }),
    });
  };
}
