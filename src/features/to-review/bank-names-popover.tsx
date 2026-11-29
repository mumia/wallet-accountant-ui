import { InfoIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "../../components/ui/popover";
import type { BankNames } from "../../lib/bank-names";

const fields = ["payer", "payee", "merchant"] as const;

/**
 * The button after a row's Party that opens the bank's names, each as the bank
 * gave it, and the rule the Party follows. The rule reads the same on every
 * row: which name became this row's Party is the backend's to say, not ours.
 */
export function BankNamesPopover({ name, bankNames }: { name: string; bankNames: BankNames }) {
  const { t } = useTranslation("toReview");
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground"
            aria-label={t("bankNames.button", { party: name })}
          />
        }
      >
        <InfoIcon aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="start">
        <PopoverTitle>{t("bankNames.title")}</PopoverTitle>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {fields.map((field) => {
            const value = bankNames[field];
            return (
              value !== undefined && (
                <div key={field} className="contents">
                  <dt className="text-muted-foreground">{t(`bankNames.${field}`)}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              )
            );
          })}
        </dl>
        <PopoverDescription className="text-xs">{t("bankNames.rule")}</PopoverDescription>
      </PopoverContent>
    </Popover>
  );
}
