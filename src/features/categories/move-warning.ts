// The Category-move warning (budgets spec, "The Category-move warning"):
// moving a budgeted root under another Category merges its Budget into the
// new root's (ADR-0028), which moving it back won't undo.
import { topLevel } from "../../components/category-picker";
import { selfAndDescendants, type CategoryNode } from "../../lib/categories";

export interface MoveWarning {
  /** "addedTo" when the new root has a Budget too; "movesTo" when it has none. */
  kind: "addedTo" | "movesTo";
  category: string;
  root: string;
}

/** The root Category a Category sits under, or itself for a root. */
export function rootOf(tree: readonly CategoryNode[], id: string): CategoryNode | undefined {
  return tree.find((root) => selfAndDescendants([root], id).size > 0);
}

/**
 * The warning for moving `category` to `target` (a Category's ID, or the top
 * level), given whether it and the target's root are budgeted (undefined
 * while unknown). None for a sub-Category, a move to the top level, or an
 * unbudgeted root; none either until both Budgets are known.
 */
export function moveWarning({
  tree,
  category,
  target,
  budgeted,
  rootBudgeted,
}: {
  tree: readonly CategoryNode[];
  category: CategoryNode;
  target: string | null;
  budgeted: boolean | undefined;
  rootBudgeted: boolean | undefined;
}): MoveWarning | undefined {
  if (category.parent_id !== undefined || target === null || target === topLevel) {
    return undefined;
  }
  const root = rootOf(tree, target);
  if (budgeted !== true || root === undefined || rootBudgeted === undefined) {
    return undefined;
  }
  return { kind: rootBudgeted ? "addedTo" : "movesTo", category: category.name, root: root.name };
}
