import type { components } from "../api/schema.gen";

/** The payer, payee and merchant as the bank's file gave them. */
export type BankNames = components["schemas"]["BankNames"];

const comparable = (name: string) => name.trim().toLowerCase();

/**
 * Whether the bank's names say something the Party doesn't: some bank name
 * differs from it, compared trimmed and ignoring case. A missing Party differs
 * from any name (party-names spec, "Bank names in To review").
 *
 * It never works out which name became the Party: that rule is the backend's.
 */
export function bankNamesSayMore(
  party: string | undefined,
  bankNames: BankNames | undefined,
): boolean {
  if (bankNames === undefined) {
    return false;
  }
  const names = [bankNames.payer, bankNames.payee, bankNames.merchant].filter(
    (name): name is string => name !== undefined,
  );
  if (party === undefined) {
    return names.length > 0;
  }
  return names.some((name) => comparable(name) !== comparable(party));
}
