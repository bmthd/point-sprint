import { syncEnabledQueryOptions } from "./queries.ts";
import { CURRENT_SCHEMA_VERSION } from "@workspaces/domain";
import { atom } from "jotai";
import { atomWithQuery, queryClientAtom } from "jotai-tanstack-query";
import { type SyncOutcome, createSyncRunner, syncOnce } from "#/storage/sync-engine.ts";
import { syncServerAtom } from "#/routes/-sync-server.ts";
import { OutdatedDatabaseError } from "#/storage/repository.ts";
import { repositoryAtom } from "./repository.ts";

export type SyncStatus =
  | { state: "off" }
  | { state: "syncing"; lastSyncedAt: Date | undefined }
  | { state: "synced"; lastSyncedAt: Date }
  /** Not connected: the changes wait on this device. */
  | { state: "offline"; lastSyncedAt: Date | undefined }
  | { state: "signed-out" }
  | { state: "failed"; lastSyncedAt: Date | undefined };

export const syncStatusAtom = atom<SyncStatus>({ state: "off" });

/** Whether this device syncs: it keeps the keys. */
export const syncEnabledQueryAtom = atomWithQuery((get) =>
  syncEnabledQueryOptions({ repository: get(repositoryAtom) }),
);

const lastSyncedAt = (status: SyncStatus) =>
  "lastSyncedAt" in status ? status.lastSyncedAt : undefined;

/** Starts a round of sync, set by `syncAtom` once the app runs in the browser. */
export const requestSyncAtom = atom<{ request: () => Promise<void> }>({
  request: async () => {},
});

const WRITE_DELAY_MS = 2000;

/**
 * Syncs when the app opens, 2 seconds after a change is saved (changes made meanwhile go with it),
 * when the tab comes back to the front, and when the device is back online. Flags `syncOutdatedAtom`
 * when a newer app wrote rows this one cannot read.
 */
export const syncOutdatedAtom = atom(false);

export const syncAtom = atom(null, (get, set) => {
  const repository = get(repositoryAtom);
  const client = get(queryClientAtom);
  const server = get(syncServerAtom);
  let previous: SyncStatus = { state: "off" };
  const setStatus = (status: SyncStatus) => {
    previous = status;
    set(syncStatusAtom, status);
  };
  const round = async (): Promise<SyncOutcome | "offline" | "failed"> => {
    try {
      if (!(await repository.sync.meta.get())) return { status: "off" };
      if (!navigator.onLine) return "offline";
      setStatus({ state: "syncing", lastSyncedAt: lastSyncedAt(previous) });
      return await syncOnce({ repository, server, version: CURRENT_SCHEMA_VERSION });
    } catch (error) {
      if (error instanceof OutdatedDatabaseError) return { status: "outdated" };
      console.warn("[sync] round failed", error);
      return navigator.onLine ? "failed" : "offline";
    }
  };
  const runner = createSyncRunner(round, (outcome) => {
    const at = lastSyncedAt(previous);
    if (outcome === "offline") return setStatus({ state: "offline", lastSyncedAt: at });
    if (outcome === "failed") return setStatus({ state: "failed", lastSyncedAt: at });
    switch (outcome.status) {
      case "off":
        return setStatus({ state: "off" });
      case "signed-out":
        return setStatus({ state: "signed-out" });
      case "outdated":
        setStatus({ state: "failed", lastSyncedAt: at });
        return set(syncOutdatedAtom, true);
      case "refused":
        return setStatus({ state: "failed", lastSyncedAt: at });
      case "synced":
        setStatus({ state: "synced", lastSyncedAt: new Date() });
        if (outcome.received) void client.invalidateQueries();
    }
  });
  set(requestSyncAtom, { request: runner.request });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const afterWrite = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void runner.request(), WRITE_DELAY_MS);
  };
  const unsubscribe = client.getMutationCache().subscribe((event) => {
    if (event.type === "updated" && event.action.type === "success") afterWrite();
  });
  const onVisible = () => {
    if (document.visibilityState === "visible") void runner.request();
  };
  const onOnline = () => void runner.request();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  void runner.request();
  return () => {
    clearTimeout(timer);
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", onOnline);
  };
});

syncAtom.onMount = (start) => start();
