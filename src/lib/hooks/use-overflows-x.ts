import { useCallback, useState } from "react";

/**
 * Whether an element's content is wider than the element, so that it scrolls
 * sideways. Give the returned ref to the element: it follows resizes of the
 * element and of its children. The state is set from the observer's callback,
 * never in an effect.
 */
export function useOverflowsX(): [
  ref: (element: HTMLElement | null) => (() => void) | undefined,
  overflows: boolean,
] {
  const [overflows, setOverflows] = useState(false);
  const ref = useCallback((element: HTMLElement | null) => {
    if (element === null || typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      setOverflows(element.scrollWidth > element.clientWidth);
    });
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, overflows];
}
