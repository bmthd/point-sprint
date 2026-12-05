import type { RefCallback } from "react";
import { expect, test, vi } from "vite-plus/test";
import { mergeRefs } from "./index.ts";

test("merged refs attach and clean up object and callback refs", () => {
  const element = {};
  const object: { current: object | null } = { current: null };
  const cleanup = vi.fn();
  const withCleanup = vi.fn<RefCallback<object>>(() => cleanup);
  const withoutCleanup = vi.fn<RefCallback<object>>(() => {});
  const ref = mergeRefs(object, withCleanup, withoutCleanup, undefined);
  const detach = ref(element);
  expect(object.current).toBe(element);
  expect(withCleanup).toHaveBeenCalledExactlyOnceWith(element);
  expect(withoutCleanup).toHaveBeenCalledExactlyOnceWith(element);
  expect(detach).toBeTypeOf("function");
  if (typeof detach !== "function") throw new Error("missing cleanup");
  detach();
  expect(object.current).toBeNull();
  expect(cleanup).toHaveBeenCalledOnce();
  expect(withCleanup).toHaveBeenCalledTimes(1);
  expect(withoutCleanup).toHaveBeenLastCalledWith(null);
});
