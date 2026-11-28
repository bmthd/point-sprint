import { expect, test, vi } from "vite-plus/test";
import type { RakutenItem, SearchResult } from "#/rakuten/item-search.ts";
import { type ItemSearch, guideItemSearch } from "./guide-items.ts";
import type { ItemQuery } from "./item-query.ts";

const item = (fields: Partial<RakutenItem> = {}): RakutenItem => ({
  itemCode: "shop-a:10000001",
  name: "はとむぎ粉 330g",
  taxIncludedPrice: 1000,
  shopCode: "shop-a",
  shopName: "ショップA",
  pointRate: 1,
  pageUrl: "https://item.rakuten.co.jp/shop-a/item-1/",
  itemUrl:
    "https://hb.afl.rakuten.co.jp/hgc/x/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Fshop-a%2Fitem-1%2F",
  affiliateUrl:
    "https://hb.afl.rakuten.co.jp/hgc/x/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Fshop-a%2Fitem-1%2F",
  imageUrl: "https://thumbnail.image.rakuten.co.jp/@0_mall/shop-a/item-1.jpg?_ex=128x128",
  ...fields,
});

const options = () => ({ wait: vi.fn(async (_ms: number) => {}), warn: vi.fn() });

const detergent: ItemQuery = { keyword: "洗剤", hits: 3 };
const food: ItemQuery = { genreId: 100227, hits: 6 };

test("calls one after another, 1.1 seconds apart, even when asked at once", async () => {
  const events: string[] = [];
  const search = vi.fn<ItemSearch>(async (params) => {
    events.push(`start ${params.hits}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push(`end ${params.hits}`);
    return { ok: true, items: [item()] };
  });
  const opts = options();
  const searchFor = guideItemSearch(search, opts);
  await Promise.all([searchFor(detergent), searchFor(food)]);

  expect(search.mock.calls).toEqual([
    [{ keyword: "洗剤", hits: 3, imageFlag: 1 }],
    [{ genreId: 100227, hits: 6, imageFlag: 1 }],
  ]);
  expect(events).toEqual(["start 3", "end 3", "start 6", "end 6"]);
  expect(opts.wait.mock.calls).toEqual([[1100]]);
});

test("the same query is called once, for every guide that has it", async () => {
  const search = vi.fn<ItemSearch>(async () => ({ ok: true, items: [item()] }));
  const searchFor = guideItemSearch(search, options());
  const [first, again] = await Promise.all([
    searchFor(detergent),
    searchFor({ hits: 3, keyword: "洗剤" }),
  ]);
  expect(again).toBe(first);
  expect(search).toHaveBeenCalledOnce();
});

test("keeps what a list shows: the price with tax, and the affiliate link", async () => {
  const search = vi.fn<ItemSearch>(async () => ({
    ok: true,
    items: [
      item(),
      // Listed without tax: left out, since the list shows prices with tax.
      item({ itemCode: "shop-a:2", taxIncludedPrice: undefined }),
      // No affiliate id: the item page.
      item({
        itemCode: "shop-b:3",
        affiliateUrl: "",
        itemUrl: "https://item.rakuten.co.jp/shop-b/item-3/",
        imageUrl: undefined,
      }),
    ],
  }));
  expect(await guideItemSearch(search, options())(detergent)).toEqual([
    {
      itemCode: "shop-a:10000001",
      name: "はとむぎ粉 330g",
      price: 1000,
      shopName: "ショップA",
      imageUrl: "https://thumbnail.image.rakuten.co.jp/@0_mall/shop-a/item-1.jpg?_ex=256x256",
      url: item().affiliateUrl,
    },
    {
      itemCode: "shop-b:3",
      name: "はとむぎ粉 330g",
      price: 1000,
      shopName: "ショップA",
      imageUrl: undefined,
      url: "https://item.rakuten.co.jp/shop-b/item-3/",
    },
  ]);
});

test("a failed call rejects its query only, says why, and the next is still called", async () => {
  const failed: SearchResult = { ok: false, error: { reason: "network" } };
  const search = vi
    .fn<ItemSearch>()
    .mockResolvedValueOnce(failed)
    .mockResolvedValue({ ok: true, items: [item()] });
  const opts = options();
  const searchFor = guideItemSearch(search, opts);
  const [first, next] = await Promise.allSettled([searchFor(detergent), searchFor(food)]);
  expect(first).toMatchObject({ status: "rejected", reason: expect.any(Error) });
  expect(next).toMatchObject({ status: "fulfilled", value: [expect.anything()] });
  expect(opts.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('"network"'));
});

const rateLimited: SearchResult = { ok: false, error: { reason: "rate-limited" } };

test("a call answered 429 is called again after a wait, until it is answered", async () => {
  const search = vi
    .fn<ItemSearch>()
    .mockResolvedValueOnce(rateLimited)
    .mockResolvedValueOnce(rateLimited)
    .mockResolvedValue({ ok: true, items: [item()] });
  const opts = options();
  expect(await guideItemSearch(search, opts)(detergent)).toHaveLength(1);
  expect(search).toHaveBeenCalledTimes(3);
  expect(opts.wait.mock.calls).toEqual([[2000], [4000]]);
});

test("a query still answered 429 after the retries rejects", async () => {
  const search = vi.fn<ItemSearch>().mockResolvedValue(rateLimited);
  const opts = options();
  await expect(guideItemSearch(search, opts)(detergent)).rejects.toThrow("rate-limited");
  expect(search).toHaveBeenCalledTimes(4);
  expect(opts.wait.mock.calls).toEqual([[2000], [4000], [8000]]);
});

test("a query that rejected is searched again when asked again", async () => {
  const search = vi
    .fn<ItemSearch>()
    .mockResolvedValueOnce(rateLimited)
    .mockResolvedValue({ ok: true, items: [item()] });
  const searchFor = guideItemSearch(search, { ...options(), retryWaitsMs: [] });
  await expect(searchFor(detergent)).rejects.toThrow("rate-limited");
  expect(await searchFor(detergent)).toHaveLength(1);
});

test("a failure other than 429 is not retried", async () => {
  const search = vi
    .fn<ItemSearch>()
    .mockResolvedValue({ ok: false, error: { reason: "http", status: 400 } });
  await expect(guideItemSearch(search, options())(detergent)).rejects.toThrow("400");
  expect(search).toHaveBeenCalledOnce();
});
