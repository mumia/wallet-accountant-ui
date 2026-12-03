import { useId, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { Month } from "../lib/month";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "./ui/field";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

const monthNumbers = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));

function monthName(number: string, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { month: "long" }).format(
    new Date(2000, Number(number) - 1, 1),
  );
}

/**
 * Any month, past or future, as a month and a year (budgets spec, "Change
 * Budget dialog"): a native select of the months and a four-digit year field.
 * `januariesOnly` fixes the month at January, so only the year is chosen.
 */
export function MonthInput({
  label,
  value,
  onValueChange,
  januariesOnly = false,
  hideLabel = false,
  description,
  error,
  yearRef,
  disabled,
  locale,
}: {
  label: string;
  value: Month;
  onValueChange: (value: Month) => void;
  januariesOnly?: boolean;
  /** Keeps the label for assistive technology only, where the field speaks for itself. */
  hideLabel?: boolean;
  /** Help shown under the field and linked to both its controls. */
  description?: string;
  error?: string;
  /** The year field, which a form focuses on an error. */
  yearRef?: Ref<HTMLInputElement>;
  disabled?: boolean;
  /** For tests; the User's locale otherwise. */
  locale?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [year = "", month = "01"] = value.split("-");
  const [yearText, setYearText] = useState(year);
  // When the value changes from outside (a snap to January, a reset), the text follows.
  const [shownYear, setShownYear] = useState(year);
  if (year !== shownYear) {
    setShownYear(year);
    setYearText(year);
  }
  const shownError = error;
  const describedBy = [
    description === undefined ? undefined : `${id}-description`,
    shownError === undefined ? undefined : `${id}-error`,
  ]
    .filter(Boolean)
    .join(" ");
  const shownMonth = januariesOnly ? "01" : month;

  return (
    <FieldSet data-invalid={shownError !== undefined} className="gap-2">
      <FieldLegend variant="label" className={hideLabel ? "sr-only" : undefined}>
        {label}
      </FieldLegend>
      <div className="flex flex-wrap gap-2">
        <NativeSelect
          aria-label={t("monthInput.month")}
          aria-describedby={describedBy === "" ? undefined : describedBy}
          value={shownMonth}
          disabled={disabled === true || januariesOnly}
          className="min-w-36"
          onChange={(event) => {
            onValueChange(`${year}-${event.target.value}` as Month);
          }}
        >
          {monthNumbers.map((number) => (
            <NativeSelectOption key={number} value={number}>
              {monthName(number, locale)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Input
          ref={yearRef}
          aria-label={t("monthInput.year")}
          aria-describedby={describedBy === "" ? undefined : describedBy}
          aria-invalid={shownError !== undefined}
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          disabled={disabled}
          className="w-24 tabular-nums"
          value={yearText}
          onChange={(event) => {
            const text = event.target.value.trim();
            setYearText(text);
            if (/^\d{4}$/.test(text) && text !== "0000") {
              setShownYear(text);
              onValueChange(`${text}-${shownMonth}` as Month);
            }
          }}
          // A year left half typed goes back to the month's own.
          onBlur={() => {
            setYearText(year);
          }}
        />
      </div>
      {description !== undefined && (
        <FieldDescription id={`${id}-description`}>{description}</FieldDescription>
      )}
      {shownError !== undefined && <FieldError id={`${id}-error`}>{shownError}</FieldError>}
    </FieldSet>
  );
}
