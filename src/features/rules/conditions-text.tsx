import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import type { RuleConditions } from "../../components/rules";
import { conditionsSummary } from "./conditions-summary";

/** A Rule's conditions as one line: "Other party contains *mercadona* · money out · Main". */
export function ConditionsText({
  conditions,
  accountName,
}: {
  conditions: RuleConditions;
  accountName: (accountId: string) => string | undefined;
}) {
  const { t } = useTranslation("rules");
  return conditionsSummary(conditions, accountName, t).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && " · "}
      {part.text}
      {part.value !== undefined && (
        <>
          {" "}
          <em>{part.value}</em>
        </>
      )}
    </Fragment>
  ));
}
