import { expect, test, vi } from "vite-plus/test";
import type { GuideItem, GuideItemSearch } from "./guide-items.ts";
import { loadArticle } from "./articles.ts";
import { itemQueriesIn, itemQueryKey } from "./item-query.ts";
import { loadGuide } from "./load-guide.ts";

const item: GuideItem = {
  itemCode: "shop-a:1",
  name: "はとむぎ粉 330g",
  price: 1000,
  shopName: "ショップA",
  imageUrl: undefined,
  url: "https://hb.afl.rakuten.co.jp/hgc/x/",
};

const now = () => new Date("2026-10-08T00:00:00Z");

test("searches each list of the guide, and keeps the items by its query", async () => {
  const article = await loadArticle("1000yen-items");
  const [first, ...rest] = itemQueriesIn(article?.body ?? "").map(itemQueryKey);
  // The first list finds nothing; the others find an item.
  const search = vi.fn<GuideItemSearch>(async (query) =>
    itemQueryKey(query) === first ? [] : [item],
  );
  const guide = await loadGuide("1000yen-items", search, now);

  expect(guide?.article.title).toBe("1000円ポッキリで買えるもの");
  expect(search).toHaveBeenCalledTimes(rest.length + 1);
  expect(guide?.lists).toEqual(
    Object.fromEntries([[first, []], ...rest.map((key) => [key, [item]])]),
  );
  expect(guide?.fetchedAt).toBe("2026-10-08T00:00:00.000Z");
});

test("without a search, the guide has no items", async () => {
  expect((await loadGuide("1000yen-items", undefined, now))?.lists).toEqual({});
});

test("an unknown slug finds no guide", async () => {
  expect(await loadGuide("no-such-guide", undefined, now)).toBeUndefined();
});
