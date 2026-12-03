import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { calculate } from "#/calculate/calculate.ts";
import { createPlan, eventPlanName, ownPlanName } from "#/master/create-plan.ts";
import { isRakumaBenefit } from "#/master/rakuma.ts";
import type { Benefit } from "#/model/benefit.ts";
import type { OfficialEvent } from "#/model/official-event.ts";
import type { Order } from "#/model/order.ts";
import { type Plan, PlanSchema } from "#/model/plan.ts";
import type { Shop } from "#/model/shop.ts";
import { attachToEvent, carryOverToEvent, movedOrderDate } from "./attach-event.ts";

const SHOP_A = "a0000000-0000-4000-8000-000000000001";
const SHOP_B = "b0000000-0000-4000-8000-000000000002";
const now = "2026-10-01T00:00:00.000Z";
/** A day of the event, which the orders outside its period move to. */
const TODAY = "2026-10-06";

const event: OfficialEvent = {
  id: "marathon-2026-10-04",
  name: "お買い物マラソン第一弾",
  period: { start: "2026-10-04", end: "2026-10-09" },
  benefits: [
    {
      id: "b31ed383-3fb7-425f-9391-70ecc965aa0e",
      kind: "shop-around",
      category: "campaign",
      label: "ショップ買いまわり",
      enabled: true,
      amountBasis: "tax-excluded",
      capScope: "campaign",
      sharedKey: "marathon-2026-10-04",
      conditions: { dateRule: { type: "range", start: "2026-10-04", end: "2026-10-09" } },
      params: { tiers: [{ minShops: 2, rate: 1 }], cap: 7000, roundingUnit: "item" },
    },
  ],
};

const handMade: Benefit = {
  id: "c0000000-0000-4000-8000-000000000001",
  kind: "shop-around",
  category: "campaign",
  label: "買いまわり（手動）",
  enabled: true,
  amountBasis: "tax-excluded",
  capScope: "campaign",
  conditions: { dateRule: { type: "range", start: "2026-10-01", end: "2026-10-20" } },
  params: { tiers: [{ minShops: 2, rate: 1 }], cap: 5000, roundingUnit: "item" },
};

const order = (id: string, shopId: string, date: string): Order => ({
  id,
  shopId,
  date,
  lineItems: [
    {
      id: `${id.slice(0, 8)}-0000-4000-8000-0000000000ff`,
      name: "item",
      unitPrice: 1100,
      quantity: 1,
      taxRate: 0.1,
      discount: 0,
    },
  ],
  onHold: false,
  tags: [],
});
const INSIDE = order("01000000-0000-4000-8000-000000000001", SHOP_A, "2026-10-05");
const OUTSIDE = order("02000000-0000-4000-8000-000000000002", SHOP_B, "2026-10-15");

const shops: Shop[] = [SHOP_A, SHOP_B].map((id) => ({
  id,
  channel: "rakuten-ichiba",
  name: "shop",
  tags: [],
  updatedAt: now,
}));

function idSequence(prefix: string) {
  let next = 0;
  return () => `${prefix}0000000-0000-4000-8000-${String(++next).padStart(12, "0")}`;
}

/** A plan made without an event, then edited by hand: its period, a fixed campaign entered, a campaign added. */
function ownPlan(): Plan {
  const plan = createPlan({
    id: "f0000000-0000-4000-8000-000000000001",
    name: "自分の計画",
    now,
    newId: idSequence("e"),
  });
  const [firstFixed, ...restFixed] = plan.benefits;
  if (!firstFixed) throw new Error("no fixed campaigns");
  return {
    ...plan,
    period: { start: "2026-10-01", end: "2026-10-20" },
    benefits: [{ ...firstFixed, enabled: true }, ...restFixed, handMade],
    orders: [INSIDE, OUTSIDE],
  };
}

test("an attached plan has the period, benefits and event of a plan made from the event", () => {
  const own = ownPlan();
  const attached = attachToEvent(own, event, idSequence("d"), TODAY);
  const made = createPlan({ id: own.id, name: own.name, event, now, newId: idSequence("e") });

  expect(attached.officialEventId).toBe(event.id);
  expect(attached.period).toEqual(event.period);
  // The ラクマ購入 +1倍 takes a new id from each sequence, so its id is left out.
  const shape = (benefits: Benefit[]) =>
    benefits.map((benefit) =>
      isRakumaBenefit(benefit)
        ? { ...benefit, id: "rakuma", enabled: true }
        : { ...benefit, enabled: true },
    );
  expect(shape(attached.benefits)).toEqual(shape(made.benefits));
  expect(attached.benefits.some((benefit) => benefit.id === handMade.id)).toBe(false);
  expect(v.parse(PlanSchema, attached)).toEqual(attached);
});

test("the fixed campaigns keep their ids and whether the user entered them", () => {
  const own = ownPlan();
  const fixed = own.benefits.filter((benefit) => benefit.id !== handMade.id);
  const attached = attachToEvent(own, event, idSequence("d"), TODAY);
  expect(attached.benefits.slice(event.benefits.length + 1)).toEqual(fixed);
  expect(attached.benefits[event.benefits.length + 1]?.enabled).toBe(true);
});

test("a fixed campaign the plan lacks is added disabled, as createPlan adds it", () => {
  const own = ownPlan();
  const [, ...rest] = own.benefits;
  const attached = attachToEvent({ ...own, benefits: rest }, event, idSequence("d"), TODAY);
  const added = attached.benefits[event.benefits.length + 1];
  expect(added?.id).toBe("d0000000-0000-4000-8000-000000000001");
  expect(added?.enabled).toBe(false);
  expect(added?.sharedKey).toBe(own.benefits[0]?.sharedKey);
});

test("the ラクマ購入 +1倍 stays on, with the new event's days and key", () => {
  const made = createPlan({
    id: "f0000000-0000-4000-8000-000000000002",
    name: "plan",
    event,
    now,
    newId: idSequence("e"),
  });
  const rakuma = made.benefits.find(isRakumaBenefit);
  if (!rakuma) throw new Error("no ラクマ購入");
  const on = {
    ...made,
    benefits: made.benefits.map((b) => (b.id === rakuma.id ? { ...b, enabled: true } : b)),
  };
  const next: OfficialEvent = {
    ...event,
    id: "marathon-2026-11-19",
    period: { start: "2026-11-19", end: "2026-11-25" },
  };
  const attached = attachToEvent(on, next, idSequence("d"), TODAY);
  const kept = attached.benefits.filter(isRakumaBenefit);
  expect(kept).toHaveLength(1);
  expect(kept[0]).toMatchObject({
    id: rakuma.id,
    enabled: true,
    sharedKey: "rakuma:marathon-2026-11-19",
    conditions: { dateRule: { type: "range", start: "2026-11-19", end: "2026-11-25" } },
  });
});

test("the orders stay, and one outside the new period moves into it", () => {
  const own = ownPlan();
  const attached = attachToEvent(own, event, idSequence("d"), TODAY);
  expect(attached.orders).toEqual([INSIDE, { ...OUTSIDE, date: TODAY }]);

  const result = calculate(attached, shops);
  expect(result.warnings).not.toContainEqual(
    expect.objectContaining({ type: "order-outside-period" }),
  );
  expect(result.shopCount).toBe(2);
});

test("the plan and the event are not changed", () => {
  const own = ownPlan();
  const before = structuredClone({ own, event });
  const attached = attachToEvent(own, event, idSequence("d"), TODAY);
  const first = attached.benefits[0];
  if (!first) throw new Error("no benefits");
  first.label = "changed";
  expect({ own, event }).toEqual(before);
});

test("carrying a held plan over attaches it to the event and releases it", () => {
  const own = { ...ownPlan(), onHold: true };
  const carried = carryOverToEvent(own, event, idSequence("d"), TODAY, undefined);
  expect(carried).toEqual(
    attachToEvent({ ...own, onHold: undefined }, event, idSequence("d"), TODAY),
  );
  expect(carried).not.toHaveProperty("onHold");
  expect(own.onHold).toBe(true);
});

test.each([
  ["before the event", "2026-10-01", "2026-10-04"],
  ["on its first day", "2026-10-04", "2026-10-04"],
  ["during the event", "2026-10-06", "2026-10-06"],
  ["on its last day", "2026-10-09", "2026-10-09"],
  ["after the event", "2026-10-12", "2026-10-09"],
])(
  "orders outside the new period move to today, or the nearest day of it, %s",
  (_, today, date) => {
    const period = { start: "2026-10-04", end: "2026-10-09" };
    expect(movedOrderDate(period, today)).toBe(date);
    const own = ownPlan();
    const attached = attachToEvent(own, event, idSequence("d"), today);
    expect(attached.orders).toEqual([INSIDE, { ...OUTSIDE, date }]);
    expect(own.orders).toEqual([INSIDE, OUTSIDE]);
  },
);

const previous: OfficialEvent = {
  id: "marathon-2026-09-19",
  name: "お買い物マラソン第三弾",
  period: { start: "2026-09-19", end: "2026-09-24" },
  benefits: [],
};

test.each([
  ["a plan made without an event takes the event's name", ownPlanName(TODAY), undefined],
  ["a plan made from its event before takes the new one's", eventPlanName(previous), previous],
])("%s", (_, name, before) => {
  const named = { ...ownPlan(), name };
  expect(attachToEvent(named, event, idSequence("d"), TODAY, before).name).toBe(
    "10月 お買い物マラソン第一弾",
  );
  expect(carryOverToEvent(named, event, idSequence("d"), TODAY, before).name).toBe(
    "10月 お買い物マラソン第一弾",
  );
});

test.each([
  ["a name the user gave stays", "自分の計画", previous],
  ["a name made from an event no longer known stays", eventPlanName(previous), undefined],
])("%s", (_, name, before) => {
  const named = { ...ownPlan(), name };
  expect(carryOverToEvent(named, event, idSequence("d"), TODAY, before).name).toBe(name);
});
