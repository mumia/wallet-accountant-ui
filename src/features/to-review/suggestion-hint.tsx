import { useTranslation } from "react-i18next";

import { Button } from "../../components/ui/button";
import type { CategorySuggestion, SuggestionHint } from "./category-suggestions";

/**
 * A pending row's suggestions beside its picker (rules-and-suggestions spec,
 * "Suggestions in To review"): the badge, whose ID the picker's
 * `aria-describedby` names; or the chips, each a toggle button picking its
 * Category, with the Conflict note.
 */
export function SuggestionHintView({
  hint,
  badgeId,
  rowLabel,
  shown,
  labelOf,
  nameOf,
  onPick,
}: {
  hint: SuggestionHint;
  badgeId: string;
  rowLabel: string;
  /** The Category the row's picker shows. */
  shown: string | undefined;
  /** Why it's suggested: "Rule: Supermarket", "Learned", "Similar". */
  labelOf: (suggestion: CategorySuggestion) => string;
  nameOf: (categoryId: string) => string | undefined;
  onPick: (categoryId: string) => void;
}) {
  const { t } = useTranslation("toReview");
  if (hint.kind === "badge") {
    return (
      <span
        id={badgeId}
        className="mt-1 inline-block rounded-full border bg-muted px-2 py-0.5 text-xs text-muted-foreground"
      >
        {labelOf(hint.suggestion)}
      </span>
    );
  }
  return (
    <div className="mt-1 grid gap-1">
      {hint.conflict && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{t("suggested.conflict")}</p>
      )}
      <div
        role="group"
        aria-label={t("suggested.chips", { row: rowLabel })}
        className="flex flex-wrap gap-1"
      >
        {hint.suggestions.map((suggestion) => {
          const name = nameOf(suggestion.category_id);
          if (name === undefined) {
            return null;
          }
          const pressed = shown === suggestion.category_id;
          return (
            <Button
              key={suggestion.category_id}
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={pressed}
              className="rounded-full aria-pressed:border-primary aria-pressed:text-primary"
              onClick={() => {
                onPick(suggestion.category_id);
              }}
            >
              {/* One inline run, so its name reads "Food, Similar". */}
              <span>
                {name}
                <span className="font-normal">, {labelOf(suggestion)}</span>
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
