import { useQueryClient } from "@tanstack/react-query";
import { Link, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { LoadError } from "../../components/load-error";
import { MainLandmark } from "../../components/main-landmark";
import { forgetLastHousehold, forgetRealm } from "../../lib/last-location";

/**
 * `GET /realms/{id}/households/{id}` got 404: the User isn't a member of the
 * Household (spec, "Losing access"); or, without a Household, the Realm
 * answered 404, so they aren't admitted to it (realms spec, "Losing your
 * place"; ticket 05 gives that its own screen). It's an error, not the
 * router's notFound(), because a notFound() from a screen inside the Household
 * (an unknown Account, say) goes to the nearest route with a not-found
 * component; this way those keep their own "Not found" inside the shell.
 */
export class NotAMemberError extends Error {
  readonly realmId: string;
  readonly householdId: string | undefined;

  constructor(realmId: string, householdId?: string) {
    super(
      householdId === undefined
        ? `Not admitted to Realm ${realmId}`
        : `Not a member of Household ${householdId}`,
    );
    this.realmId = realmId;
    this.householdId = householdId;
    this.name = "NotAMemberError";
  }
}

/** The Realm's and the Household's error screen: NotAMember for a NotAMemberError, else LoadError. */
export function HouseholdError(props: ErrorComponentProps) {
  return props.error instanceof NotAMemberError ? (
    <NotAMember realmId={props.error.realmId} householdId={props.error.householdId} />
  ) : (
    <LoadError {...props} />
  );
}

/**
 * A Household the User isn't a member of, or a Realm they aren't admitted to:
 * the link is wrong, or a member removed them, found on opening it or when the
 * shell's Household query refetches. `/` must not lead back here, so it is
 * forgotten as the last location and the lists are read again.
 */
function NotAMember({
  realmId,
  householdId,
}: {
  realmId: string;
  householdId?: string | undefined;
}) {
  const { t } = useTranslation("shell");
  const { api } = useApi();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (householdId === undefined) {
      forgetRealm(realmId);
      void queryClient.invalidateQueries({ queryKey: api.queryOptions("get", "/realms").queryKey });
    } else {
      forgetLastHousehold(realmId, householdId);
    }
    void queryClient.invalidateQueries({
      queryKey: api.queryOptions("get", "/realms/{realm_id}/households", {
        params: { path: { realm_id: realmId } },
      }).queryKey,
    });
  }, [api, queryClient, realmId, householdId]);

  return (
    <MainLandmark className="mx-auto grid max-w-xl gap-3 p-8">
      <h1 className="text-xl font-semibold">{t("notAMember.title")}</h1>
      <p className="text-muted-foreground">{t("notAMember.body")}</p>
      <p>
        <Link to="/" className="underline underline-offset-4">
          {t("notAMember.home")}
        </Link>
      </p>
    </MainLandmark>
  );
}
