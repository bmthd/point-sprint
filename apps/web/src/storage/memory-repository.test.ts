import "fake-indexeddb/auto";
import {
  DEFAULT_ACCOUNT_ID,
  type Plan,
  type Profile,
  type Shop,
  type SpuMonth,
} from "@workspaces/domain";
import { expect, test } from "vite-plus/test";
import { createIndexedDbRepository } from "./indexed-db-repository.ts";
import { createMemoryRepository } from "./memory-repository.ts";
import type { Repository } from "./repository.ts";

const now = "2026-10-05T00:00:00.000Z";
const planA: Plan = {
  id: "00000000-0000-4000-8000-00000000000a",
  name: "A",
  period: { start: "2026-10-04", end: "2026-10-11" },
  benefits: [],
  orders: [],
  updatedAt: now,
};
const planB: Plan = { ...planA, id: "00000000-0000-4000-8000-00000000000b", name: "B" };
// Omits `tags` so both implementations must apply the schema default.
const shop = {
  id: "00000000-0000-4000-8000-000000000002",
  channel: "rakuten-ichiba",
  name: "ショップA",
  updatedAt: now,
} as Shop;
const profile: Profile = { updatedAt: now };
const october: SpuMonth = {
  id: `${DEFAULT_ACCOUNT_ID}:2026-10`,
  accountId: DEFAULT_ACCOUNT_ID,
  month: "2026-10",
  enabledIds: [],
  updatedAt: now,
};

async function scenario(repo: Repository) {
  await repo.plans.put(planB);
  await repo.plans.put(planA);
  await repo.plans.put({ ...planA, name: "A2" });
  await repo.shops.put(shop);
  await repo.profile.put(profile);
  await repo.spuMonths.put(october);
  await repo.spuMonths.put({ ...october, enabledIds: ["x"] });
  const invalidPut = await repo.plans.put({ ...planA, id: "x" }).then(
    () => "resolved",
    () => "rejected",
  );
  const afterPuts = {
    plans: await repo.plans.list(),
    planA: await repo.plans.get(planA.id),
    missing: await repo.plans.get("00000000-0000-4000-8000-0000000000ff"),
    shops: await repo.shops.list(),
    profile: await repo.profile.get(),
    spuMonths: await repo.spuMonths.list(),
  };
  await repo.plans.delete(planB.id);
  const afterDelete = await repo.plans.list();
  await repo.clear();
  return {
    invalidPut,
    afterPuts,
    afterDelete,
    afterClear: {
      plans: await repo.plans.list(),
      shops: await repo.shops.list(),
      profile: await repo.profile.get(),
      spuMonths: await repo.spuMonths.list(),
    },
    quarantined: await repo.quarantined(),
    wasReset: repo.wasReset(),
  };
}

test("memory repository behaves like the IndexedDB one", async () => {
  const fromMemory = await scenario(createMemoryRepository());
  const fromIndexedDb = await scenario(createIndexedDbRepository({ name: "memory-contract" }));

  expect(fromMemory).toEqual(fromIndexedDb);
  expect(fromMemory.invalidPut).toBe("rejected");
  expect(fromMemory.afterPuts.plans.map((p) => p.name)).toEqual(["A2", "B"]);
  expect(fromMemory.afterPuts.shops[0]?.tags).toEqual([]);
  expect(fromMemory.afterPuts.spuMonths).toEqual([{ ...october, enabledIds: ["x"] }]);
  expect(fromMemory.afterClear).toEqual({
    plans: [],
    shops: [],
    profile: undefined,
    spuMonths: [],
  });
});

test("memory repository starts from the initial data and does not share references", async () => {
  const repo = createMemoryRepository({ plans: [planA], shops: [shop], profile });

  const listed = await repo.plans.list();
  listed[0]!.name = "changed";

  expect(await repo.plans.get(planA.id)).toEqual(planA);
  expect(await repo.profile.get()).toEqual(profile);
  expect(await repo.shops.list()).toHaveLength(1);
});

async function noticeScenario(repo: Repository) {
  await repo.noticeReads.markRead(["sync"]);
  await repo.noticeReads.markRead(["sync", "rebuilt"]);
  const afterReads = await repo.noticeReads.list();
  const pending = (await repo.sync.pending())
    .map(({ kind, id, updatedAt }) => ({ kind, id, updatedAt }))
    .toSorted((a, b) => a.id.localeCompare(b.id));
  await repo.clear();
  return { afterReads, pending, afterClear: await repo.noticeReads.list() };
}

test("a notice read stays read from the first time, in both repositories", async () => {
  let tick = 0;
  const clock = () => new Date(Date.parse(now) + 1000 * tick++);
  const fromMemory = await noticeScenario(createMemoryRepository({}, { now: clock }));
  tick = 0;
  const fromIndexedDb = await noticeScenario(
    createIndexedDbRepository({ name: "notice-contract", now: clock }),
  );

  expect(fromMemory).toEqual(fromIndexedDb);
  expect(fromMemory.afterReads).toEqual([
    { id: "rebuilt", updatedAt: "2026-10-05T00:00:01.000Z" },
    { id: "sync", updatedAt: "2026-10-05T00:00:00.000Z" },
  ]);
  expect(fromMemory.pending).toHaveLength(2);
  expect(fromMemory.afterClear).toEqual([]);
});
