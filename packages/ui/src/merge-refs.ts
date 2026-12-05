import type { Ref, RefCallback } from "react";

/**
 * Combines refs while preserving React 19 callback cleanups.
 *
 * Yamada UI 2.3.4's `mergeRefs` drops the cleanup a callback ref returns. Remove this file, its
 * test and its export once `@yamada-ui/react` is 2.3.5 or later, which has the fix
 * (yamada-ui/yamada-ui#8099); then replace `useMemo(() => mergeRefs(...), [...])` with
 * `useMergeRefs(...)`, which keeps the same callback while the refs are unchanged (#8102).
 */
export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
  return (element) => {
    const cleanups = refs.map((ref) => {
      if (typeof ref === "function") {
        const cleanup = ref(element);
        return typeof cleanup === "function" ? cleanup : () => ref(null);
      }
      if (ref) {
        ref.current = element;
        return () => {
          ref.current = null;
        };
      }
      return undefined;
    });
    return () => {
      for (const cleanup of cleanups) cleanup?.();
    };
  };
}
