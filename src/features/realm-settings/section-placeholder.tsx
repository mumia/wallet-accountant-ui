import { useTranslation } from "react-i18next";

import { RealmSettingsPage } from "./realm-settings-page";

/**
 * A section of Realm settings still to come: Admissions (ticket 07),
 * Invitations (08) and Notifications (09) each replace theirs with a page.
 */
export function SectionPlaceholder({
  section,
}: {
  section: "admissions" | "invitations" | "notifications";
}) {
  const { t } = useTranslation("realms");
  return (
    <RealmSettingsPage title={t(`settings.${section}`)}>
      <p className="text-muted-foreground">{t("settings.placeholder")}</p>
    </RealmSettingsPage>
  );
}
