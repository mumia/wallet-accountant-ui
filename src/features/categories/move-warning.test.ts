import { describe, expect, it } from "vitest";

import { topLevel } from "../../components/category-picker";
import type { CategoryNode } from "../../lib/categories";
import { categoryTree } from "../../test/categories";
import { moveWarning, rootOf } from "./move-warning";

/** The test tree's Category with the ID. */
function node(id: string): CategoryNode {
  const find = (nodes: readonly CategoryNode[]): CategoryNode | undefined =>
    nodes.find((n) => n.category_id === id) ??
    nodes.map((n) => find(n.children ?? [])).find((n) => n !== undefined);
  const found = find(categoryTree);
  if (found === undefined) {
    throw new Error(`No Category ${id}`);
  }
  return found;
}

const transport = node("transport");

describe("rootOf", () => {
  it("is the root a Category sits under, at any depth, or the root itself", () => {
    expect(rootOf(categoryTree, "coffee")?.name).toBe("Food");
    expect(rootOf(categoryTree, "food")?.name).toBe("Food");
    expect(rootOf(categoryTree, "nowhere")).toBeUndefined();
  });
});

describe("moveWarning", () => {
  const warn = (options: Partial<Parameters<typeof moveWarning>[0]>) =>
    moveWarning({
      tree: categoryTree,
      category: transport,
      target: "coffee",
      budgeted: true,
      rootBudgeted: true,
      ...options,
    });

  it("says the Budget is added to the new root's when both are budgeted", () => {
    expect(warn({})).toEqual({ kind: "addedTo", category: "Transport", root: "Food" });
  });

  it("says the Budget moves to the new root when it has none", () => {
    expect(warn({ rootBudgeted: false })).toEqual({
      kind: "movesTo",
      category: "Transport",
      root: "Food",
    });
  });

  it("says nothing for an unbudgeted root, a sub-Category or a move to the top level", () => {
    expect(warn({ budgeted: false })).toBeUndefined();
    expect(warn({ category: node("groceries"), target: "transport" })).toBeUndefined();
    expect(warn({ target: topLevel })).toBeUndefined();
    expect(warn({ target: null })).toBeUndefined();
  });

  it("waits until both Budgets are known", () => {
    expect(warn({ budgeted: undefined })).toBeUndefined();
    expect(warn({ rootBudgeted: undefined })).toBeUndefined();
  });
});
