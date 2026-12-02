import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAuth, type ErrorContext } from "react-oidc-context";

import { MainLandmark } from "../components/main-landmark";

import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { currentPage, type SessionEndedSignal } from "./session";

/**
 * Shows the app only to a signed-in User. Anyone else goes to Zitadel and comes
 * back to the same page (react-oidc-context finishes the sign-in on
 * /auth/callback before this renders the app).
 *
 * A failed background renewal is not a failed sign-in: the session retries it
 * or, if Zitadel refused it, the session-ended dialog asks to sign in again.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const auth = useAuth();
  const failure = auth.error?.source === "renewSilent" ? undefined : auth.error;
  const mustSignIn =
    !auth.isLoading &&
    !auth.isAuthenticated &&
    failure === undefined &&
    auth.activeNavigator === undefined;

  useEffect(() => {
    if (mustSignIn) {
      void auth.signinRedirect({ state: currentPage() });
    }
  }, [mustSignIn, auth]);

  if (failure !== undefined) {
    return (
      <SignInFailed
        failure={failure}
        tryAgain={() => void auth.signinRedirect({ state: currentPage() })}
      />
    );
  }
  if (!auth.isAuthenticated) {
    return (
      <main aria-busy="true">
        <p>{t("signIn.signingIn")}</p>
      </main>
    );
  }
  return children;
}

/** fetch rejects with a TypeError when the request never got an answer. */
function unreachable(failure: ErrorContext): boolean {
  return failure.innerError instanceof TypeError;
}

/** Signing in failed: what went wrong, the details, and "Try again". */
function SignInFailed({ failure, tryAgain }: { failure: ErrorContext; tryAgain: () => void }) {
  const { t } = useTranslation();
  const offline = unreachable(failure);
  return (
    <MainLandmark className="mx-auto grid max-w-xl gap-3 p-8">
      <div role="alert" className="grid gap-3">
        <h1 className="text-xl font-semibold">
          {offline ? t("signIn.unreachable.title") : t("signIn.failed.title")}
        </h1>
        <p className="text-muted-foreground">
          {offline ? t("signIn.unreachable.detail") : t("signIn.failed.detail")}
        </p>
        <p className="text-muted-foreground text-sm">
          {t("signIn.details", { message: failure.message })}
        </p>
      </div>
      <div>
        <Button onClick={tryAgain}>{t("signIn.tryAgain")}</Button>
      </div>
    </MainLandmark>
  );
}

/**
 * "Your session has ended — Sign in again" (spec, "Talking to the API"): shown
 * when the token couldn't be renewed. Signing in comes back to the same page;
 * input in an open form is lost.
 */
export function SessionEndedDialog({ signal }: { signal: SessionEndedSignal }) {
  const { t } = useTranslation();
  const auth = useAuth();
  const ended = useSyncExternalStore(signal.subscribe, signal.ended);
  const [dismissed, setDismissed] = useState(false);

  return (
    <Dialog
      open={ended && !dismissed}
      onOpenChange={(open) => {
        setDismissed(!open);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("sessionEnded.title")}</DialogTitle>
          <DialogDescription>{t("sessionEnded.body")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => void auth.signinRedirect({ state: currentPage() })}>
            {t("sessionEnded.signIn")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
