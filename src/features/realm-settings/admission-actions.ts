import type { components } from "../../api/schema.gen";

type Admission = components["schemas"]["Admission"];

/** An action on an Admissions row: offered or absent, and when offered, why it's turned off. */
export interface AdmissionActions {
  /** Make Operator, for a non-Operator. */
  promote: { offered: boolean };
  /**
   * Remove as Operator, for an Operator, yourself included: off for the
   * Realm's only one; for yourself it asks first.
   */
  demote:
    | { offered: false }
    | { offered: true; disabled: "last-operator" | undefined; confirmSelf: boolean };
  /** Revoke Admission: off for an Operator, who must be removed as one first. */
  revoke: { offered: true; disabled: "operator" | undefined } | { offered: false };
}

/**
 * Which actions an Admissions row gets (realms spec, "Realm settings:
 * Admissions"), given whether it's `isYou` and how many `operators` the Realm
 * has. The backend refuses the same cases (`last-operator`,
 * `operator-admission`); the screen turns them off first.
 */
export function admissionActions(
  admission: Pick<Admission, "is_operator">,
  { isYou, operators }: { isYou: boolean; operators: number },
): AdmissionActions {
  if (!admission.is_operator) {
    return {
      promote: { offered: true },
      demote: { offered: false },
      revoke: { offered: true, disabled: undefined },
    };
  }
  return {
    promote: { offered: false },
    demote: {
      offered: true,
      disabled: operators <= 1 ? "last-operator" : undefined,
      confirmSelf: isYou,
    },
    revoke: { offered: true, disabled: "operator" },
  };
}
