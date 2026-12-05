import { useTranslation } from "react-i18next";

import type { ScheduledTerm } from "./scheduled-query";
import { expectsText, type TextContext } from "./scheduled-text";

/**
 * A term in words: "-€850.00 a month on the 1st · Housing", the amount in
 * the positive colour for money in (its sign says so too).
 */
export function ExpectsCell({
  term,
  ...names
}: { term: ScheduledTerm } & Pick<TextContext, "accountName" | "categoryName">) {
  const { t } = useTranslation("scheduled");
  const { amount, sign, schedule, target } = expectsText(term, { t, ...names });
  return (
    <span>
      <span className={`tabular ${sign === 1 ? "text-positive" : ""}`}>{amount}</span> {schedule}
      {target !== undefined && ` ${target}`}
    </span>
  );
}
