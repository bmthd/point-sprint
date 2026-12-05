import { createStore } from "jotai";
import { expect, test, vi } from "vite-plus/test";
import { syncAtom, syncStatusAtom } from "./sync.ts";

test("subscribing starts sync and unsubscribing removes its event listeners", async () => {
  const addDocument = vi.spyOn(document, "addEventListener");
  const removeDocument = vi.spyOn(document, "removeEventListener");
  const addWindow = vi.spyOn(window, "addEventListener");
  const removeWindow = vi.spyOn(window, "removeEventListener");
  const store = createStore();
  const unsubscribe = store.sub(syncAtom, () => {});
  const visibility = addDocument.mock.calls.find(([name]) => name === "visibilitychange")?.[1];
  const online = addWindow.mock.calls.find(([name]) => name === "online")?.[1];
  expect(visibility).toBeTypeOf("function");
  expect(online).toBeTypeOf("function");
  await expect.poll(() => store.get(syncStatusAtom)).toEqual({ state: "off" });
  unsubscribe();
  expect(removeDocument).toHaveBeenCalledWith("visibilitychange", visibility);
  expect(removeWindow).toHaveBeenCalledWith("online", online);
  vi.restoreAllMocks();
});
