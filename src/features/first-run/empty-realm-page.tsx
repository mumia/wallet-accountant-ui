import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { useApi } from "../../api/context";
import { buttonVariants } from "../../components/ui/button";
import { saveLastLocation } from "../../lib/last-location";
import { useRealmId } from "../../lib/realm-id";
import { RealmRow } from "../../components/realm-row";
import { FirstRunCard } from "./first-run-card";

/**
 * A Realm with no Households of the User's (realms spec, "Routes"): they're
 * offered to create one, under the Realm row, which names the Realm and
 * switches to another; an Operator is offered Realm settings too. The Realm's
 * layout route has read the Realm.
 */
export function EmptyRealmPage() {
  const { t } = useTranslation("firstRun");
  const { t: tRealms } = useTranslation("realms");
  const { api } = useApi();
  const realmId = useRealmId();
  const { data: realm } = api.useSuspenseQuery("get", "/realms/{realm_id}", {
    params: { path: { realm_id: realmId } },
  });

  useEffect(() => {
    saveLastLocation(realmId);
  }, [realmId]);

  return (
    <FirstRunCard
      title={t("emptyRealm.title")}
      description={t("emptyRealm.description", { realm: realm.name })}
      above={<RealmRow />}
    >
      <div className="flex flex-wrap gap-2">
        <Link
          to="/realms/$realmId/households/new"
          params={{ realmId }}
          className={buttonVariants()}
        >
          {t("emptyRealm.create")}
        </Link>
        {realm.is_operator && (
          <Link
            to="/realms/$realmId/settings/general"
            params={{ realmId }}
            className={buttonVariants({ variant: "outline" })}
          >
            {tRealms("emptyRealm.settings")}
          </Link>
        )}
      </div>
    </FirstRunCard>
  );
}
