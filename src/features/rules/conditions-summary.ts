import type { TFunction } from "i18next";

import type { RuleConditions } from "../../components/rules";

/** One condition as the list reads it: words, then the value compared, if any. */
export interface SummaryPart {
  text: string;
  value?: string;
}

/**
 * A Rule's conditions as the list reads them, joined with " · " when shown:
 * "Other party contains mercadona", "Description starts with trf", "money
 * out", the Account's name. An operator or direction the UI doesn't know
 * reads as sent.
 */
export function conditionsSummary(
  conditions: RuleConditions,
  accountName: (accountId: string) => string | undefined,
  t: TFunction<"rules">,
): SummaryPart[] {
  const parts: SummaryPart[] = [];
  for (const key of ["party", "description"] as const) {
    const condition = conditions[key];
    if (condition !== undefined) {
      const { operator, value } = condition;
      const verb =
        operator === "EQUALS" || operator === "CONTAINS" || operator === "STARTS_WITH"
          ? t(`summary.operators.${operator}`)
          : operator;
      parts.push({ text: `${t(`summary.${key}`)} ${verb}`, value });
    }
  }
  const { direction, account_id } = conditions;
  if (direction !== undefined) {
    parts.push({
      text: direction === "IN" || direction === "OUT" ? t(`summary.${direction}`) : direction,
    });
  }
  if (account_id !== undefined) {
    parts.push({ text: accountName(account_id) ?? t("summary.deletedAccount") });
  }
  return parts;
}
