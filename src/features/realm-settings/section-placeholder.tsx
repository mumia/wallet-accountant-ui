import { useTranslation } from "react-i18next";

import { RealmSettingsPage } from "./realm-settings-page";

/** A section of Realm settings still to come: Invitations (ticket 08) replaces it with a page. */
export function SectionPlaceholder({ section }: { section: "invitations" }) {
  const { t } = useTranslation("realms");
  return (
    <RealmSettingsPage title={t(`settings.${section}`)}>
      <p className="text-muted-foreground">{t("settings.placeholder")}</p>
    </RealmSettingsPage>
  );
}
