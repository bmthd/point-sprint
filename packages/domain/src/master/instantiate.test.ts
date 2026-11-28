import { describe, expect, test } from "vite-plus/test";
import { calculateAll } from "#/calculate/calculate.ts";
import type { Benefit } from "#/model/benefit.ts";
import type { CampaignTemplate } from "#/model/campaign-template.ts";
import type { OrderTag } from "#/model/common.ts";
import type { Plan } from "#/model/plan.ts";
import type { Shop } from "#/model/shop.ts";
import { campaignTemplates } from "./campaigns.ts";
import {
  campaignInputOf,
  editCampaign,
  hasCampaignOccurrence,
  instantiateCampaign,
  templateOfCampaign,
} from "./instantiate.ts";

const NEW_ID = "99999999-9999-4999-8999-999999999999";
const SHOP = "a0000000-0000-4000-8000-000000000001";
const PLAN_1 = "f0000000-0000-4000-8000-000000000001";
const PLAN_2 = "f0000000-0000-4000-8000-000000000002";

function template(id: string): CampaignTemplate {
  const found = campaignTemplates.find((t) => t.id === id);
  if (!found) throw new Error(`missing template ${id}`);
  return found;
}

describe("instantiateCampaign", () => {
  test("fixed template copies the benefit with a new id", () => {
    const t = template("pointday");
    const before = structuredClone(t);
    const b = instantiateCampaign(t, { id: NEW_ID });
    expect(b).toEqual({ ...t.benefit, id: NEW_ID });
    expect(b.sharedKey).toBe("pointday");
    expect(b).not.toBe(t.benefit);
    expect(b.conditions).not.toBe(t.benefit.conditions);
    expect(t).toEqual(before);
  });

  test("user-dates template sets dates and rate", () => {
    const t = template("sports-win");
    const b = instantiateCampaign(t, { id: NEW_ID, dates: ["2026-10-05"], rate: 2 });
    expect(b.conditions?.dateRule).toEqual({ type: "dates", dates: ["2026-10-05"] });
    expect(b.kind === "rate-bonus" && b.params.rate).toBe(2);
    expect(b.sharedKey).toBe("sports-win");
    expect(t.benefit.kind === "rate-bonus" && t.benefit.params.rate).toBe(1);
    expect(t.benefit.conditions?.dateRule).toBeUndefined();
  });

  test("user-dates without dates throws", () => {
    const t = template("sports-win");
    expect(() => instantiateCampaign(t, { id: NEW_ID })).toThrow(/dates/);
    expect(() => instantiateCampaign(t, { id: NEW_ID, dates: [] })).toThrow(/dates/);
  });

  test("user-period template scopes sharedKey by period start", () => {
    const t = template("39shop");
    const b = instantiateCampaign(t, {
      id: NEW_ID,
      period: { start: "2026-10-04", end: "2026-10-11" },
    });
    expect(b.sharedKey).toBe("39shop:2026-10-04");
    expect(b.conditions?.dateRule).toEqual({
      type: "range",
      start: "2026-10-04",
      end: "2026-10-11",
    });
    expect(t.benefit.sharedKey).toBe("39shop");
  });

  test("user-period without period throws", () => {
    expect(() => instantiateCampaign(template("39shop"), { id: NEW_ID })).toThrow(/period/);
  });

  test("pointday cap is shared across two plans in the same month", () => {
    const pointday = template("pointday");
    const enabled = (id: string): Benefit => ({
      ...instantiateCampaign(pointday, { id }),
      enabled: true,
    });
    const shop: Shop = {
      id: SHOP,
      channel: "rakuten-ichiba",
      name: "shop",
      tags: [],
      updatedAt: "2026-10-04T00:00:00Z",
    };
    const plan = (id: string, benefitId: string, orderId: string, date: string): Plan => ({
      id,
      name: "plan",
      period: { start: "2026-10-01", end: "2026-10-31" },
      benefits: [enabled(benefitId)],
      orders: [
        {
          id: orderId,
          shopId: SHOP,
          date,
          // 66,000 yen incl. 10% tax = 60,000 yen excl. tax -> 600 raw points.
          lineItems: [
            {
              id: `${orderId.slice(0, 8)}-0000-4000-8000-000000000000`,
              name: "item",
              unitPrice: 66000,
              quantity: 1,
              taxRate: 0.1,
              discount: 0,
            },
          ],
          onHold: false,
          tags: [],
        },
      ],
      updatedAt: "2026-10-04T00:00:00Z",
    });
    const b1 = "b1000000-0000-4000-8000-000000000001";
    const b2 = "b2000000-0000-4000-8000-000000000002";
    const results = calculateAll(
      [
        plan(PLAN_1, b1, "01000000-0000-4000-8000-000000000001", "2026-10-05"),
        plan(PLAN_2, b2, "02000000-0000-4000-8000-000000000002", "2026-10-10"),
      ],
      [shop],
    );
    const capped = (planId: string, benefitId: string) =>
      results.get(planId)?.benefitTotals.find((t) => t.benefitId === benefitId)?.cappedPoints ?? 0;
    expect(capped(PLAN_1, b1) + capped(PLAN_2, b2)).toBe(1000);
  });
});

const REPEAT_SHOP = "a0000000-0000-4000-8000-000000000002";
const ORDER = (n: number) => `0${n}000000-0000-4000-8000-00000000000${n}`;
const ITEM = (n: number) => `1${n}000000-0000-4000-8000-00000000000${n}`;
const PERIOD = { start: "2026-10-01", end: "2026-10-31" };

const emptyPlan = (benefits: Benefit[]): Plan => ({
  id: PLAN_1,
  name: "plan",
  period: PERIOD,
  benefits,
  orders: [],
  updatedAt: "2026-10-04T00:00:00Z",
});

describe("user templates", () => {
  test("repeat template targets repeat orders over 3,980 yen", () => {
    const benefit = instantiateCampaign(template("repeat"), { id: NEW_ID, period: PERIOD });
    const order = (n: number, unitPrice: number, repeat: boolean) => ({
      id: ORDER(n),
      shopId: REPEAT_SHOP,
      date: "2026-10-05",
      lineItems: [
        { id: ITEM(n), name: "item", unitPrice, quantity: 1, taxRate: 0.1 as const, discount: 0 },
      ],
      onHold: false,
      tags: repeat ? (["repeat"] satisfies OrderTag[]) : [],
    });
    const plan: Plan = {
      ...emptyPlan([benefit]),
      orders: [order(1, 3980, true), order(2, 3979, true), order(3, 3980, false)],
    };
    const shop: Shop = {
      id: REPEAT_SHOP,
      channel: "rakuten-ichiba",
      name: "shop",
      tags: [],
      updatedAt: "2026-10-04T00:00:00Z",
    };
    const result = calculateAll([plan], [shop]).get(PLAN_1);
    // 3,980 yen incl. tax = 3,619 yen excl. tax → 36 points at +1.
    expect(result?.breakdown).toEqual([{ lineItemId: ITEM(1), source: NEW_ID, points: 36 }]);
  });

  test("manual shop-around template can be instantiated with a custom cap", () => {
    const t = template("shop-around-manual");
    expect(t.occurrence).toBe("user-period");
    const b = instantiateCampaign(t, { id: NEW_ID, period: PERIOD, cap: 5000 });
    expect(b.kind).toBe("shop-around");
    expect(b.kind === "shop-around" && b.params.tiers).toHaveLength(9);
    expect(b.params.cap).toBe(5000);
    expect(b.capScope).toBe("campaign");
    expect(b.sharedKey).toBe("shop-around:2026-10-01");
    expect(t.benefit.params.cap).toBe(7000);
  });

  test("manual spend-tiers template runs over its period and can be added repeatedly", () => {
    const t = template("spend-tiers-manual");
    const b = instantiateCampaign(t, { id: NEW_ID, period: PERIOD });
    expect(b).toMatchObject({ kind: "spend-tiers", enabled: true, params: { cap: 1000 } });
    expect(b.conditions.dateRule).toEqual({ type: "range", ...PERIOD });
    expect(hasCampaignOccurrence(emptyPlan([b]), t, { period: PERIOD })).toBe(false);
  });

  test("pointback template is added once per round, with the cap shared by the round's plans", () => {
    const t = template("pointback");
    const round = { start: "2026-05-19", end: "2026-05-20" };
    const b = instantiateCampaign(t, { id: NEW_ID, period: round });
    expect(b).toMatchObject({
      kind: "spend-tiers",
      enabled: true,
      capScope: "campaign",
      sharedKey: "pointback:2026-05-19",
      params: { cap: 5000 },
    });
    expect(b.conditions.dateRule).toEqual({ type: "range", ...round });
    expect(hasCampaignOccurrence(emptyPlan([b]), t, { period: round })).toBe(true);
    expect(
      hasCampaignOccurrence(emptyPlan([b]), t, {
        period: { start: "2026-12-13", end: "2026-12-15" },
      }),
    ).toBe(false);
    // A round the user added, so it can be renamed or removed.
    expect(templateOfCampaign(b)?.id).toBe("pointback");
  });

  test("instantiate overrides cap, minOrderAmount and label", () => {
    const t = template("39shop");
    const b = instantiateCampaign(t, {
      id: NEW_ID,
      period: PERIOD,
      cap: 1500,
      minOrderAmount: 5000,
      label: "39ショップ（10月）",
    });
    expect(b.params.cap).toBe(1500);
    expect(b.conditions.minOrderAmount).toBe(5000);
    expect(b.label).toBe("39ショップ（10月）");
    expect(t.benefit.params.cap).toBe(3000);
    expect(t.benefit.conditions.minOrderAmount).toBe(3980);
    expect(t.benefit.label).toBe("39ショップ");
  });

  test("user-dates and user-period instances are enabled", () => {
    const dates = instantiateCampaign(template("sports-win"), {
      id: NEW_ID,
      dates: ["2026-10-05"],
    });
    const period = instantiateCampaign(template("39shop"), { id: NEW_ID, period: PERIOD });
    const fixed = instantiateCampaign(template("pointday"), { id: NEW_ID });
    expect(dates.enabled).toBe(true);
    expect(period.enabled).toBe(true);
    expect(fixed.enabled).toBe(false);
  });

  test("custom template has no sharedKey and a plan-scoped cap", () => {
    const t = template("custom-rate");
    const b = instantiateCampaign(t, { id: NEW_ID, period: PERIOD, rate: 3 });
    expect(b.kind === "rate-bonus" && b.params.rate).toBe(3);
    expect(b.sharedKey).toBeUndefined();
    expect(b.capScope).toBe("plan");
    expect(b.params.cap).toBeUndefined();
  });
});

describe("hasCampaignOccurrence", () => {
  test("fixed template is present once added", () => {
    const t = template("pointday");
    expect(hasCampaignOccurrence(emptyPlan([]), t, {})).toBe(false);
    const plan = emptyPlan([instantiateCampaign(t, { id: NEW_ID })]);
    expect(hasCampaignOccurrence(plan, t, {})).toBe(true);
  });

  test("hasCampaignOccurrence detects same period", () => {
    const t = template("39shop");
    const plan = emptyPlan([instantiateCampaign(t, { id: NEW_ID, period: PERIOD })]);
    expect(hasCampaignOccurrence(plan, t, { period: PERIOD })).toBe(true);
    expect(
      hasCampaignOccurrence(plan, t, { period: { start: "2026-10-02", end: "2026-10-31" } }),
    ).toBe(false);
    expect(hasCampaignOccurrence(plan, template("repeat"), { period: PERIOD })).toBe(false);
  });

  test("hasCampaignOccurrence detects overlapping dates", () => {
    const t = template("sports-win");
    const plan = emptyPlan([
      instantiateCampaign(t, { id: NEW_ID, dates: ["2026-10-05", "2026-10-06"] }),
    ]);
    expect(hasCampaignOccurrence(plan, t, { dates: ["2026-10-06", "2026-10-07"] })).toBe(true);
    expect(hasCampaignOccurrence(plan, t, { dates: ["2026-10-07"] })).toBe(false);
  });

  test("templates without sharedKey can be added repeatedly", () => {
    const t = template("custom-rate");
    const plan = emptyPlan([instantiateCampaign(t, { id: NEW_ID, period: PERIOD })]);
    expect(hasCampaignOccurrence(plan, t, { period: PERIOD })).toBe(false);
  });
});

describe("wonderful day, 24-hour and two-shop templates", () => {
  const SHOPS = [1, 2, 3].map((n): Shop => ({
    id: `a0000000-0000-4000-8000-00000000001${n}`,
    channel: "rakuten-ichiba",
    name: "shop",
    tags: [],
    updatedAt: "2026-10-04T00:00:00Z",
  }));
  const order = (
    n: number,
    shop: number,
    date: string,
    unitPrice: number,
    tags: OrderTag[] = [],
  ) => ({
    id: ORDER(n),
    shopId: SHOPS[shop - 1]!.id,
    date,
    lineItems: [
      { id: ITEM(n), name: "item", unitPrice, quantity: 1, taxRate: 0.1 as const, discount: 0 },
    ],
    onHold: false,
    tags,
  });
  const resultOf = (benefits: Benefit[], orders: Plan["orders"]) => {
    const result = calculateAll([{ ...emptyPlan(benefits), orders }], SHOPS).get(PLAN_1);
    if (!result) throw new Error("no result");
    return result;
  };
  const pointsOf = (result: ReturnType<typeof resultOf>, source: string) =>
    result.breakdown.filter((row) => row.source === source);

  test("wonderful day is added once, on, and can be deleted as the user's own", () => {
    const t = template("wonderfulday");
    expect(t.addedByUser).toBe(true);
    const b = instantiateCampaign(t, { id: NEW_ID });
    expect(b).toMatchObject({ enabled: true, sharedKey: "wonderfulday" });
    expect(b.conditions.dateRule).toEqual({ type: "daysOfMonth", days: [1] });
    expect(hasCampaignOccurrence(emptyPlan([]), t, {})).toBe(false);
    expect(hasCampaignOccurrence(emptyPlan([b]), t, {})).toBe(true);
    expect(templateOfCampaign(b)?.id).toBe("wonderfulday");
  });

  test("wonderful day gives +2 to the orders of the 1st when they total 3,000 yen incl. tax", () => {
    const benefit = instantiateCampaign(template("wonderfulday"), { id: NEW_ID });
    const reached = resultOf(
      [benefit],
      [
        order(1, 1, "2026-10-01", 2000),
        order(2, 2, "2026-10-01", 1000),
        order(3, 1, "2026-10-02", 5000),
      ],
    );
    expect(reached.rates[NEW_ID]).toBe(2);
    expect(reached.spendTotals[NEW_ID]).toBe(3000);
    expect(pointsOf(reached, NEW_ID).map((row) => row.lineItemId)).toEqual([ITEM(1), ITEM(2)]);
    const short = resultOf(
      [benefit],
      [order(1, 1, "2026-10-01", 2999), order(3, 1, "2026-10-02", 5000)],
    );
    expect(short.rates[NEW_ID]).toBe(0);
    expect(pointsOf(short, NEW_ID)).toEqual([]);
  });

  test("24-hour gives +9 only to the orders of its day tagged 24h", () => {
    const benefit = instantiateCampaign(template("24h"), { id: NEW_ID, dates: ["2026-10-10"] });
    const result = resultOf(
      [benefit],
      [
        order(1, 1, "2026-10-10", 11000, ["24h"]),
        order(2, 2, "2026-10-10", 11000),
        order(3, 1, "2026-10-11", 11000, ["24h"]),
      ],
    );
    // 11,000 yen incl. tax = 10,000 yen excl. tax → 900 points at +9.
    expect(pointsOf(result, NEW_ID)).toEqual([
      { lineItemId: ITEM(1), source: NEW_ID, points: 900 },
    ]);
  });

  test("two-shop counts the shops of its own days only, in a longer plan", () => {
    const twoShop = instantiateCampaign(template("2shop"), {
      id: NEW_ID,
      period: { start: "2026-10-05", end: "2026-10-06" },
    });
    const outside = [order(1, 1, "2026-10-04", 1000), order(2, 2, "2026-10-05", 1000)];
    const one = resultOf([twoShop], outside);
    expect(one.shopCount).toBe(2);
    expect(one.rates[NEW_ID]).toBe(0);
    expect(pointsOf(one, NEW_ID)).toEqual([]);
    const two = resultOf([twoShop], [...outside, order(3, 3, "2026-10-06", 1000)]);
    expect(two.rates[NEW_ID]).toBe(2);
    expect(pointsOf(two, NEW_ID).map((row) => row.lineItemId)).toEqual([ITEM(2), ITEM(3)]);
  });

  test("the shop-around outlook keeps following the plan's shop-around, not a two-shop", () => {
    const marathon = instantiateCampaign(template("shop-around-manual"), {
      id: "88888888-8888-4888-8888-888888888888",
      period: PERIOD,
    });
    const twoShop = instantiateCampaign(template("2shop"), {
      id: NEW_ID,
      period: { start: "2026-10-05", end: "2026-10-06" },
    });
    const orders = [order(1, 1, "2026-10-04", 1000), order(2, 2, "2026-10-05", 1000)];
    expect(resultOf([twoShop, marathon], orders).shopAroundOutlook?.benefitId).toBe(marathon.id);
    expect(resultOf([twoShop], orders).shopAroundOutlook).toBeNull();
  });
});

describe("editCampaign", () => {
  test("finds the template a campaign was made from", () => {
    const period = { start: "2026-10-04", end: "2026-10-09" };
    for (const id of [
      "sports-win",
      "39shop",
      "repeat",
      "24h",
      "2shop",
      "shop-around-manual",
      "custom-rate",
    ]) {
      const b = instantiateCampaign(template(id), {
        id: NEW_ID,
        dates: ["2026-10-05"],
        period,
        cap: 1000,
      });
      expect(templateOfCampaign(b)?.id).toBe(id);
    }
    expect(templateOfCampaign(instantiateCampaign(template("pointday"), { id: NEW_ID }))).toBe(
      undefined,
    );
  });

  test("a changed period moves the sharedKey with its start, and keeps the rest", () => {
    const t = template("repeat");
    const b = {
      ...instantiateCampaign(t, {
        id: NEW_ID,
        period: { start: "2026-10-04", end: "2026-10-09" },
        cap: 500,
        minOrderAmount: 5000,
      }),
      enabled: false,
    };
    const edited = editCampaign(t, b, { period: { start: "2026-10-05", end: "2026-10-09" } });
    expect(edited).toMatchObject({
      id: NEW_ID,
      enabled: false,
      sharedKey: "repeat:2026-10-05",
      conditions: { minOrderAmount: 5000, orderTags: ["repeat"] },
      params: { cap: 500 },
    });
    expect(campaignInputOf(edited).period).toEqual({ start: "2026-10-05", end: "2026-10-09" });
  });

  test("a sports-win day of both teams shows the other image, and back", () => {
    const t = template("sports-win");
    const b = instantiateCampaign(t, { id: NEW_ID, dates: ["2026-10-05"], rate: 1 });
    const both = editCampaign(t, b, { rate: 2 });
    expect(both.imagePath).toBe("/img/campaign/sports-w.webp");
    expect(editCampaign(t, both, { rate: 1 }).imagePath).toBe("/img/campaign/sports.webp");
  });
});

describe("ご愛顧感謝デー", () => {
  const t = template("thanks-day");
  const shop: Shop = {
    id: SHOP,
    channel: "rakuten-ichiba",
    name: "shop",
    tags: [],
    updatedAt: "2026-10-04T00:00:00Z",
  };
  // 11,000 yen incl. 10% tax = 10,000 yen excl. tax.
  const order = (n: number, date: string) => ({
    id: ORDER(n),
    shopId: SHOP,
    date,
    lineItems: [
      {
        id: ITEM(n),
        name: "item",
        unitPrice: 11000,
        quantity: 1,
        taxRate: 0.1 as const,
        discount: 0,
      },
    ],
    onHold: false,
    tags: [],
  });
  const pointsOf = (benefit: Benefit) => {
    const plan: Plan = {
      ...emptyPlan([benefit]),
      orders: [order(1, "2026-10-18"), order(2, "2026-10-19")],
    };
    return calculateAll([plan], [shop]).get(PLAN_1)?.breakdown;
  };

  test("the rank the user chose sets the rate, on the 18th only", () => {
    // プラチナ: +2.
    const added = instantiateCampaign(t, { id: NEW_ID, rate: 2 });
    expect(added).toMatchObject({ enabled: true, sharedKey: "thanks-day", params: { rate: 2 } });
    expect(pointsOf(added)).toEqual([{ lineItemId: ITEM(1), source: NEW_ID, points: 200 }]);
    // ダイヤモンド: +3.
    const diamond = editCampaign(t, added, { rate: 3 });
    expect(diamond.conditions.dateRule).toEqual({ type: "daysOfMonth", days: [18] });
    expect(pointsOf(diamond)).toEqual([{ lineItemId: ITEM(1), source: NEW_ID, points: 300 }]);
  });

  test("is added once, and can be changed and deleted as the user's own", () => {
    expect(t.addedByUser).toBe(true);
    const b = { ...instantiateCampaign(t, { id: NEW_ID }), enabled: false };
    expect(b.kind === "rate-bonus" && b.params.rate).toBe(1);
    expect(hasCampaignOccurrence(emptyPlan([]), t, {})).toBe(false);
    expect(hasCampaignOccurrence(emptyPlan([b]), t, {})).toBe(true);
    expect(templateOfCampaign(b)?.id).toBe("thanks-day");
    expect(editCampaign(t, b, { rate: 3 })).toMatchObject({ enabled: false, params: { rate: 3 } });
  });
});
