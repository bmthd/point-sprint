import { describe, expect, test } from "vite-plus/test";
import type { Benefit } from "#/model/benefit.ts";
import type { LineItem, Order } from "#/model/order.ts";
import type { Plan } from "#/model/plan.ts";
import type { Shop } from "#/model/shop.ts";
import { bigOneMoreShopGain, calculate, calculateAll, oneMoreShopGain } from "./calculate.ts";
import type { CalculationResult } from "./types.ts";

const SHOP_A = "a0000000-0000-4000-8000-000000000001";
const SHOP_B = "b0000000-0000-4000-8000-000000000002";
const SHOP_C = "c0000000-0000-4000-8000-000000000003";
const SHOP_K = "d0000000-0000-4000-8000-000000000004";
const SHOP_UNKNOWN = "e0000000-0000-4000-8000-000000000005";

const ITEM_1 = "10000000-0000-4000-8000-000000000001";
const ITEM_2 = "20000000-0000-4000-8000-000000000002";
const ITEM_3 = "30000000-0000-4000-8000-000000000003";

const ORDER_1 = "01000000-0000-4000-8000-000000000001";
const ORDER_2 = "02000000-0000-4000-8000-000000000002";
const ORDER_3 = "03000000-0000-4000-8000-000000000003";

const SPU_BASE_ID = "5b000000-0000-4000-8000-000000000001";
const SHOP_AROUND_ID = "5a000000-0000-4000-8000-000000000002";

const shop = (id: string, channel: Shop["channel"]): Shop => ({
  id,
  channel,
  name: "shop",
  tags: [],
  updatedAt: "2026-10-04T00:00:00Z",
});

const shops: Shop[] = [
  shop(SHOP_A, "rakuten-ichiba"),
  shop(SHOP_B, "rakuten-ichiba"),
  shop(SHOP_C, "rakuten-ichiba"),
  shop(SHOP_K, "rakuten-kobo"),
];

const item = (id: string, unitPrice: number, over: Partial<LineItem> = {}): LineItem => ({
  id,
  name: "item",
  unitPrice,
  quantity: 1,
  taxRate: 0.1,
  discount: 0,
  ...over,
});

const order = (id: string, shopId: string, lineItems: LineItem[], date = "2026-10-05"): Order => ({
  id,
  shopId,
  date,
  lineItems,
  onHold: false,
  tags: [],
});

const spuBase: Benefit = {
  id: SPU_BASE_ID,
  kind: "rate-bonus",
  category: "spu",
  label: "通常ポイント",
  enabled: true,
  amountBasis: "tax-excluded",
  capScope: "plan",
  conditions: {},
  params: { rate: 1, roundingUnit: "item" },
};

const tiers = [2, 3, 4, 5, 6, 7, 8, 9, 10].map((minShops) => ({
  minShops,
  rate: minShops - 1,
}));

const shopAround = (cap = 7000): Benefit => ({
  id: SHOP_AROUND_ID,
  kind: "shop-around",
  category: "campaign",
  label: "買いまわり",
  enabled: true,
  amountBasis: "tax-excluded",
  capScope: "plan",
  conditions: {},
  params: { tiers, cap, roundingUnit: "item" },
});

const plan = (orders: Order[], benefits: Benefit[] = [spuBase, shopAround()]): Plan => ({
  id: "f0000000-0000-4000-8000-000000000001",
  name: "plan",
  period: { start: "2026-10-04", end: "2026-10-11" },
  benefits,
  orders,
  updatedAt: "2026-10-04T00:00:00Z",
});

const rowsOf = (result: CalculationResult, source: string) =>
  result.breakdown.filter((row) => row.source === source);

const totalOf = (result: CalculationResult, benefitId: string) =>
  result.benefitTotals.find((t) => t.benefitId === benefitId);

function expectBreakdownSumsToTotal(result: CalculationResult) {
  expect(result.total).toBe(result.breakdown.reduce((sum, row) => sum + row.points, 0));
}

describe("calculate", () => {
  test("orders without shops receive base and shop-around points without unknown-shop warnings", () => {
    const orders = [
      order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
      order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
    ].map(({ shopId: _shopId, ...unnamed }): Order => ({
      ...unnamed,
      channel: "rakuten-ichiba",
      shopTags: [],
    }));
    const result = calculate(plan(orders), []);
    expect(result.shopCount).toBe(2);
    expect(result.total).toBe(40);
    expect(result.warnings).toEqual([]);
  });
  test("base points only", () => {
    const result = calculate(plan([order(ORDER_1, SHOP_A, [item(ITEM_1, 3300)])]), shops);
    expect(result.total).toBe(30);
    expect(result.breakdown).toEqual([{ lineItemId: ITEM_1, source: SPU_BASE_ID, points: 30 }]);
    expect(result.shopCount).toBe(1);
    expect(result.warnings).toEqual([]);
    expectBreakdownSumsToTotal(result);
  });

  test("shop-around applies to all receiving orders", () => {
    const result = calculate(
      plan([
        order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
        order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
      ]),
      shops,
    );
    expect(result.shopCount).toBe(2);
    expect(rowsOf(result, SHOP_AROUND_ID)).toEqual([
      { lineItemId: ITEM_1, source: SHOP_AROUND_ID, points: 10 },
      { lineItemId: ITEM_2, source: SHOP_AROUND_ID, points: 10 },
    ]);
    expect(totalOf(result, SHOP_AROUND_ID)).toEqual({
      benefitId: SHOP_AROUND_ID,
      rawPoints: 20,
      cappedPoints: 20,
      capReached: false,
    });
    expect(result.total).toBe(40);
    expectBreakdownSumsToTotal(result);
  });

  test("Kobo counts and receives shop-around", () => {
    const result = calculate(
      plan([
        order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
        order(ORDER_2, SHOP_K, [item(ITEM_2, 1100)]),
      ]),
      shops,
    );
    expect(result.shopCount).toBe(2);
    expect(rowsOf(result, SHOP_AROUND_ID)).toEqual([
      { lineItemId: ITEM_1, source: SHOP_AROUND_ID, points: 10 },
      { lineItemId: ITEM_2, source: SHOP_AROUND_ID, points: 10 },
    ]);
    expectBreakdownSumsToTotal(result);
  });

  test("cap is applied and allocated proportionally", () => {
    const result = calculate(
      plan(
        [
          order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
          order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
        ],
        [spuBase, shopAround(15)],
      ),
      shops,
    );
    expect(totalOf(result, SHOP_AROUND_ID)).toEqual({
      benefitId: SHOP_AROUND_ID,
      rawPoints: 20,
      cappedPoints: 15,
      capReached: true,
    });
    expect(rowsOf(result, SHOP_AROUND_ID)).toEqual([
      { lineItemId: ITEM_1, source: SHOP_AROUND_ID, points: 8, rawPoints: 10 },
      { lineItemId: ITEM_2, source: SHOP_AROUND_ID, points: 7, rawPoints: 10 },
    ]);
    expectBreakdownSumsToTotal(result);
  });

  test("a fully capped row retains its points before the cap", () => {
    const result = calculate(
      plan(
        [
          order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
          order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
        ],
        [spuBase, shopAround(0)],
      ),
      shops,
    );
    expect(rowsOf(result, SHOP_AROUND_ID)).toEqual([
      { lineItemId: ITEM_1, source: SHOP_AROUND_ID, points: 0, rawPoints: 10 },
      { lineItemId: ITEM_2, source: SHOP_AROUND_ID, points: 0, rawPoints: 10 },
    ]);
    expectBreakdownSumsToTotal(result);
  });

  test("order of orders does not change the result", () => {
    // 3 shops → +2: each item has 20 raw points; cap 10 splits into 3.33… each (tied remainders).
    const orders = [
      order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
      order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
      order(ORDER_3, SHOP_C, [item(ITEM_3, 1100)]),
    ];
    const benefits = [spuBase, shopAround(10)];
    const forward = calculate(plan(orders, benefits), shops);
    const reversed = calculate(plan([...orders].reverse(), benefits), shops);
    const sorted = (result: CalculationResult) =>
      [...result.breakdown].sort(
        (a, b) => a.lineItemId.localeCompare(b.lineItemId) || a.source.localeCompare(b.source),
      );
    expect(reversed.total).toBe(forward.total);
    expect(sorted(reversed)).toEqual(sorted(forward));
    expect(rowsOf(forward, SHOP_AROUND_ID).map((row) => row.points)).toEqual([4, 3, 3]);
    expectBreakdownSumsToTotal(forward);
    expectBreakdownSumsToTotal(reversed);
  });

  test("disabled benefits are ignored", () => {
    const result = calculate(
      plan(
        [
          order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
          order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
        ],
        [spuBase, { ...shopAround(), enabled: false }],
      ),
      shops,
    );
    expect(result.benefitTotals.map((t) => t.benefitId)).toEqual([SPU_BASE_ID]);
    expect(rowsOf(result, SHOP_AROUND_ID)).toEqual([]);
    expect(result.total).toBe(20);
    expectBreakdownSumsToTotal(result);
  });

  test("unknown shop yields a warning and is excluded from shop-around", () => {
    const result = calculate(
      plan([
        order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
        order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)]),
        order(ORDER_3, SHOP_UNKNOWN, [item(ITEM_3, 5000)]),
      ]),
      shops,
    );
    expect(result.warnings).toEqual([{ type: "unknown-shop", orderId: ORDER_3 }]);
    expect(result.shopCount).toBe(2);
    // 5,000 yen incl. tax → 4,546 yen excl. tax → 45 points.
    expect(rowsOf(result, SPU_BASE_ID)).toContainEqual({
      lineItemId: ITEM_3,
      source: SPU_BASE_ID,
      points: 45,
    });
    expect(rowsOf(result, SHOP_AROUND_ID).map((row) => row.lineItemId)).toEqual([ITEM_1, ITEM_2]);
    expectBreakdownSumsToTotal(result);
  });

  test("unknown shop is excluded from benefits restricted by channel", () => {
    const ichibaOnly: Benefit = {
      ...spuBase,
      id: "5c000000-0000-4000-8000-000000000003",
      conditions: { channels: ["rakuten-ichiba"] },
    };
    const result = calculate(
      plan([order(ORDER_1, SHOP_UNKNOWN, [item(ITEM_1, 1100)])], [ichibaOnly]),
      shops,
    );
    expect(result.breakdown).toEqual([]);
    expect(result.total).toBe(0);
    expectBreakdownSumsToTotal(result);
  });

  test("shop point rate adds a shop-rate row", () => {
    const result = calculate(
      plan([order(ORDER_1, SHOP_A, [item(ITEM_1, 1100, { shopPointRate: 3 })])]),
      shops,
    );
    expect(rowsOf(result, "shop-rate")).toEqual([
      { lineItemId: ITEM_1, source: "shop-rate", points: 20 },
    ]);
    expect(result.breakdown.at(-1)?.source).toBe("shop-rate");
    expect(result.total).toBe(30);
    expectBreakdownSumsToTotal(result);
  });

  test("out-of-period orders do not inflate the shop count", () => {
    const result = calculate(
      plan([
        order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)]),
        order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)], "2026-10-12"),
      ]),
      shops,
    );
    expect(result.shopCount).toBe(1);
    expect(rowsOf(result, SHOP_AROUND_ID).filter((r) => r.lineItemId === ITEM_1)).toEqual([]);
  });

  test("order outside the plan period yields a warning", () => {
    const result = calculate(
      plan([order(ORDER_1, SHOP_A, [item(ITEM_1, 3300)], "2026-10-12")]),
      shops,
    );
    expect(result.warnings).toEqual([{ type: "order-outside-period", orderId: ORDER_1 }]);
    expect(result.total).toBe(30);
    expectBreakdownSumsToTotal(result);
  });

  test("orders on the first and last days of an official event count, with a warning", () => {
    const result = calculate(
      {
        ...plan([
          order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)], "2026-10-04"),
          order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)], "2026-10-11"),
          order(ORDER_3, SHOP_C, [item(ITEM_3, 1100)], "2026-10-05"),
        ]),
        officialEventId: "marathon-2026-10",
      },
      shops,
    );
    expect(result.shopCount).toBe(3);
    expect(result.warnings).toEqual([
      { type: "order-on-period-edge", orderId: ORDER_1, edge: "start" },
      { type: "order-on-period-edge", orderId: ORDER_2, edge: "end" },
    ]);
  });

  test("minShopAmount leaves out the orders of shops below it over the benefit's days", () => {
    const perShop: Benefit = {
      id: "5c000000-0000-4000-8000-000000000003",
      kind: "rate-bonus",
      category: "campaign",
      label: "ラクマ購入",
      enabled: true,
      amountBasis: "tax-excluded",
      capScope: "plan",
      conditions: { minShopAmount: 1000 },
      params: { rate: 1, roundingUnit: "item" },
    };
    const result = calculate(
      plan(
        [
          // 660 + 550 = 1,210 円で、どちらの注文も対象になる。
          order(ORDER_1, SHOP_A, [item(ITEM_1, 660)]),
          order(ORDER_2, SHOP_A, [item(ITEM_2, 550)], "2026-10-06"),
          order(ORDER_3, SHOP_B, [item(ITEM_3, 880)]),
        ],
        [perShop],
      ),
      shops,
    );
    expect(rowsOf(result, perShop.id)).toEqual([
      { lineItemId: ITEM_1, source: perShop.id, points: 6 },
      { lineItemId: ITEM_2, source: perShop.id, points: 5 },
    ]);
  });

  test("orders on the first and last days of a plan of the user's own days get no warning", () => {
    const result = calculate(
      plan([
        order(ORDER_1, SHOP_A, [item(ITEM_1, 1100)], "2026-10-04"),
        order(ORDER_2, SHOP_B, [item(ITEM_2, 1100)], "2026-10-11"),
      ]),
      shops,
    );
    expect(result.warnings).toEqual([]);
  });
});

describe("spend-tiers", () => {
  const SPEND_ID = "5c000000-0000-4000-8000-000000000003";
  const spendTiers = (over: Partial<Benefit> = {}): Benefit =>
    ({
      id: SPEND_ID,
      kind: "spend-tiers",
      category: "campaign",
      label: "合計額で倍率",
      enabled: true,
      amountBasis: "tax-excluded",
      capScope: "plan",
      conditions: {},
      params: {
        tiers: [
          { minAmount: 3300, rate: 1 },
          { minAmount: 5500, rate: 2 },
        ],
        cap: 1000,
        roundingUnit: "item",
      },
      ...over,
    }) as Benefit;
  // ¥1,100 tax included is ¥1,000 tax excluded.
  const ordersOf = (count: number) =>
    [ITEM_1, ITEM_2, ITEM_3]
      .slice(0, count)
      .map((itemId, index) =>
        order([ORDER_1, ORDER_2, ORDER_3][index]!, SHOP_A, [item(itemId, 1100 * (index + 1))]),
      );

  test("the total of the orders sets the rate every order gets", () => {
    // ¥1,100 + ¥2,200 = ¥3,300 reaches the first tier; both orders get +1.
    const result = calculate(plan(ordersOf(2), [spendTiers()]), shops);
    expect(rowsOf(result, SPEND_ID).map((row) => row.points)).toEqual([10, 20]);
    expect(result.rates[SPEND_ID]).toBe(1);
    expect(result.spendTotals[SPEND_ID]).toBe(3300);
  });

  test("a total below the first tier gives nothing", () => {
    const result = calculate(plan(ordersOf(1), [spendTiers()]), shops);
    expect(rowsOf(result, SPEND_ID)).toEqual([]);
    expect(result.rates[SPEND_ID]).toBe(0);
  });

  test("a higher tier raises the rate of the earlier orders too", () => {
    // ¥1,100 + ¥2,200 + ¥3,300 = ¥6,600: +2 on all three.
    const result = calculate(plan(ordersOf(3), [spendTiers()]), shops);
    expect(rowsOf(result, SPEND_ID).map((row) => row.points)).toEqual([20, 40, 60]);
  });

  test("held orders are not summed", () => {
    const orders = ordersOf(2);
    orders[1] = { ...orders[1]!, onHold: true };
    const result = calculate(plan(orders, [spendTiers()]), shops);
    expect(result.spendTotals[SPEND_ID]).toBe(1100);
    expect(rowsOf(result, SPEND_ID)).toEqual([]);
    expect(result.heldEstimates[0]?.rates[SPEND_ID]).toBe(1);
  });

  test("only the orders matching its conditions are summed", () => {
    const orders = ordersOf(3);
    orders[2] = { ...orders[2]!, tags: ["repeat"] };
    const result = calculate(
      plan(orders, [spendTiers({ conditions: { orderTags: ["repeat"] } })]),
      shops,
    );
    expect(result.spendTotals[SPEND_ID]).toBe(3300);
    expect(rowsOf(result, SPEND_ID).map((row) => row.points)).toEqual([30]);
  });

  test("its days are the date rule's, or the plan's period without one", () => {
    const orders = [
      order(ORDER_1, SHOP_A, [item(ITEM_1, 3300)], "2026-10-05"),
      order(ORDER_2, SHOP_A, [item(ITEM_2, 3300)], "2026-10-12"),
    ];
    const inRule = calculate(
      plan(orders, [
        spendTiers({
          conditions: { dateRule: { type: "range", start: "2026-10-12", end: "2026-10-12" } },
        }),
      ]),
      shops,
    );
    expect(inRule.spendTotals[SPEND_ID]).toBe(3300);
    const inPlan = calculate(plan(orders, [spendTiers()]), shops);
    expect(inPlan.spendTotals[SPEND_ID]).toBe(3300);
  });

  test("the cap holds", () => {
    const orders = [order(ORDER_1, SHOP_A, [item(ITEM_1, 110000)])];
    const result = calculate(plan(orders, [spendTiers()]), shops);
    expect(totalOf(result, SPEND_ID)).toMatchObject({
      rawPoints: 2000,
      cappedPoints: 1000,
      capReached: true,
    });
  });
});

describe("oneMoreShopGain", () => {
  /** Orders at `count` shops of no saved shop, each ¥82,500 tax included (¥75,000 excluded). */
  const bigOrders = (count: number): Order[] =>
    Array.from({ length: count }, (_, index) => ({
      id: `0${index}000000-0000-4000-8000-000000000000`,
      channel: "rakuten-ichiba",
      shopTags: [],
      date: "2026-10-05",
      lineItems: [item(`1${index}000000-0000-4000-8000-000000000000`, 82_500)],
      onHold: false,
      tags: [],
    }));
  const gainOf = (target: Plan, today?: string) =>
    oneMoreShopGain({
      plans: [target],
      shops: [],
      results: calculateAll([target], []),
      planId: target.id,
      today: today ?? "2026-10-05",
    });
  const gainUnknownToday = (target: Plan) =>
    oneMoreShopGain({
      plans: [target],
      shops: [],
      results: calculateAll([target], []),
      planId: target.id,
      today: undefined,
    });

  test("counts the rate going up on every purchase, and the ¥1,000 item's own points", () => {
    // Before: 通常 1,500 + 買いまわり +1倍 1,500. After: the ¥1,000 item (¥910 excluded) adds 通常 9,
    // and +2倍 gives 3,000 + 18.
    expect(gainOf(plan(bigOrders(2)))).toBe(9 + 3018 - 1500);
  });

  test("does not count points over the cap", () => {
    expect(gainOf(plan(bigOrders(2), [spuBase, shopAround(2000)]))).toBe(9 + 2000 - 1500);
  });

  test("buys the item on the plan's closest day when today is outside its period", () => {
    // The shop-around of only 10/4 counts the item when it is bought on 10/4, the period's first day.
    const firstDayOnly: Benefit = {
      ...shopAround(),
      conditions: { dateRule: { type: "range", start: "2026-10-04", end: "2026-10-04" } },
    };
    const orders = bigOrders(2).map((order) => ({ ...order, date: "2026-10-04" }));
    const target = plan(orders, [spuBase, firstDayOnly]);
    expect(gainOf(target, "2026-10-01")).toBe(9 + 3018 - 1500);
    expect(gainUnknownToday(target)).toBe(9 + 3018 - 1500);
    // Bought on 10/5, the item gets only its 通常.
    expect(gainOf(target, "2026-10-05")).toBe(9);
  });

  test("is null when one more shop does not raise the rate", () => {
    expect(gainOf(plan(bigOrders(10)))).toBeNull();
    expect(gainOf(plan(bigOrders(2), [spuBase]))).toBeNull();
  });
});

test("bigOneMoreShopGain keeps a gain of 1,000P or more", () => {
  expect(bigOneMoreShopGain(999)).toBeNull();
  expect(bigOneMoreShopGain(1000)).toBe(1000);
  expect(bigOneMoreShopGain(null)).toBeNull();
});
