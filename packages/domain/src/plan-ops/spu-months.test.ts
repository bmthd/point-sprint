import { describe, expect, test } from "vite-plus/test";
import {
  BANK_CARD_ID,
  BANK_SALARY_ID,
  BOOKS_SPU_ID,
  CARD_BONUS_ID,
  CARD_NORMAL_ID,
  NORMAL_POINT_ID,
  PREMIUM_CARD_BONUS_ID,
} from "#/master/spu.ts";
import { calculate } from "#/calculate/calculate.ts";
import { capLines } from "#/calculate/cap-lines.ts";
import type { Order } from "#/model/order.ts";
import type { Plan } from "#/model/plan.ts";
import { type SpuMonth, spuMonthId } from "#/model/spu-month.ts";
import {
  enableSpu,
  hasRakutenCardSpu,
  planWithSpu,
  plansUsingSpuMonth,
  spuBenefitsOf,
  spuIdsIn,
  toggleSpu,
} from "./spu-months.ts";

const ACCOUNT = "acc00000-0000-4000-8000-000000000000";
const OTHER = "acc00000-0000-4000-8000-000000000001";

const month = (accountId: string, value: string, enabledIds: string[]): SpuMonth => ({
  id: spuMonthId(accountId, value),
  accountId,
  month: value,
  enabledIds,
  updatedAt: "2026-10-01T00:00:00.000Z",
});

describe("spuIdsIn", () => {
  test("a stored month is used as it is, with 通常ポイント on", () => {
    const months = [month(ACCOUNT, "2026-10", [BOOKS_SPU_ID])];
    expect(spuIdsIn(months, ACCOUNT, "2026-10")).toEqual(new Set([NORMAL_POINT_ID, BOOKS_SPU_ID]));
  });

  test("a new month takes only the carried items of the nearest earlier month", () => {
    const months = [
      month(ACCOUNT, "2026-08", [BANK_SALARY_ID]),
      month(ACCOUNT, "2026-09", [CARD_NORMAL_ID, CARD_BONUS_ID, BOOKS_SPU_ID]),
      month(ACCOUNT, "2026-12", [BANK_CARD_ID]),
    ];
    expect(spuIdsIn(months, ACCOUNT, "2026-11")).toEqual(
      new Set([NORMAL_POINT_ID, CARD_NORMAL_ID, CARD_BONUS_ID]),
    );
  });

  test("a month with no earlier month, or only another account's, starts with only 通常ポイント", () => {
    const months = [month(OTHER, "2026-09", [CARD_NORMAL_ID]), month(ACCOUNT, "2026-12", [])];
    expect(spuIdsIn(months, ACCOUNT, "2026-10")).toEqual(new Set([NORMAL_POINT_ID]));
  });
});

describe("toggleSpu", () => {
  test("turning the card's bonus on turns its normal points on too", () => {
    expect(new Set(toggleSpu(new Set([NORMAL_POINT_ID]), CARD_BONUS_ID))).toEqual(
      new Set([NORMAL_POINT_ID, CARD_BONUS_ID, CARD_NORMAL_ID]),
    );
  });

  test("one item of an exclusive group stays on", () => {
    expect(toggleSpu(new Set([BANK_CARD_ID]), BANK_SALARY_ID)).toEqual([BANK_SALARY_ID]);
  });
});

test("enableSpu leaves items already on as they are", () => {
  expect(new Set(enableSpu(new Set([BOOKS_SPU_ID]), [BOOKS_SPU_ID, CARD_BONUS_ID]))).toEqual(
    new Set([BOOKS_SPU_ID, CARD_BONUS_ID, CARD_NORMAL_ID]),
  );
});

test("spuBenefitsOf turns on exactly the given items", () => {
  const on = spuBenefitsOf(new Set([BOOKS_SPU_ID]))
    .filter((benefit) => benefit.enabled)
    .map((benefit) => benefit.id);
  expect(on).toEqual([BOOKS_SPU_ID]);
});

const plan = (over: Partial<Plan> = {}): Plan => ({
  id: "f0000000-0000-4000-8000-000000000001",
  name: "plan",
  period: { start: "2026-10-25", end: "2026-11-02" },
  benefits: [],
  orders: [],
  updatedAt: "2026-10-05T00:00:00.000Z",
  ...over,
});
const order = (id: string, date: string): Order => ({
  id,
  date,
  channel: "rakuten-ichiba",
  shopTags: [],
  lineItems: [{ id, name: "x", unitPrice: 11000, quantity: 1, taxRate: 0.1, discount: 0 }],
  onHold: false,
  tags: [],
});

describe("planWithSpu", () => {
  test("each order gets the SPU of its own month", () => {
    const months = [
      month(ACCOUNT, "2026-10", [BOOKS_SPU_ID]),
      month(ACCOUNT, "2026-11", []),
      month(OTHER, "2026-11", [BOOKS_SPU_ID]),
    ];
    const october = "00000000-0000-4000-8000-000000000001";
    const november = "00000000-0000-4000-8000-000000000002";
    const result = calculate(
      planWithSpu(
        plan({ orders: [order(october, "2026-10-30"), order(november, "2026-11-01")] }),
        months,
      ),
      [],
    );
    const books = result.breakdown.filter((row) => row.source === BOOKS_SPU_ID);
    expect(books.map((row) => row.lineItemId)).toEqual([october]);
    expect(books[0]?.points).toBe(50);
  });

  test("a trial SPU is turned on only for its month and account, even one the user turned off", () => {
    const months = [month(ACCOUNT, "2026-10", []), month(ACCOUNT, "2026-11", [])];
    const october = "00000000-0000-4000-8000-000000000001";
    const november = "00000000-0000-4000-8000-000000000002";
    const held = plan({ orders: [order(october, "2026-10-30"), order(november, "2026-11-01")] });
    const trial = [
      { accountId: ACCOUNT, month: "2026-10", benefitId: BOOKS_SPU_ID },
      { accountId: OTHER, month: "2026-11", benefitId: BOOKS_SPU_ID },
    ];
    const booksBenefit = planWithSpu(held, months, trial).benefits.find(
      (benefit) => benefit.id === BOOKS_SPU_ID,
    );
    expect(booksBenefit?.conditions.months).toEqual(["2026-10"]);
    expect(planWithSpu(held, months).benefits.find((b) => b.id === BOOKS_SPU_ID)?.enabled).toBe(
      false,
    );
  });

  test("an order outside the period gets the SPU of its month", () => {
    const months = [month(ACCOUNT, "2026-12", [BOOKS_SPU_ID])];
    const id = "00000000-0000-4000-8000-000000000003";
    const result = calculate(planWithSpu(plan({ orders: [order(id, "2026-12-01")] }), months), []);
    expect(result.breakdown.some((row) => row.source === BOOKS_SPU_ID)).toBe(true);
  });

  test("a plan's own SPU items are not added again", () => {
    const own = spuBenefitsOf(new Set([NORMAL_POINT_ID]));
    const ids = planWithSpu(plan({ benefits: own }), []).benefits.map((benefit) => benefit.id);
    expect(ids).toEqual(own.map((benefit) => benefit.id));
  });

  test("an order paid otherwise gets none of the card's points, and the others still do", () => {
    const months = [
      month(ACCOUNT, "2026-10", [CARD_NORMAL_ID, PREMIUM_CARD_BONUS_ID, BANK_CARD_ID]),
    ];
    const card = "00000000-0000-4000-8000-000000000001";
    const other = "00000000-0000-4000-8000-000000000002";
    const result = calculate(
      planWithSpu(
        plan({
          orders: [
            order(card, "2026-10-30"),
            { ...order(other, "2026-10-30"), rakutenCard: false },
          ],
        }),
        months,
      ),
      [],
    );
    const sourcesOf = (id: string) =>
      result.breakdown.filter((row) => row.lineItemId === id).map((row) => row.source);
    expect(sourcesOf(card)).toEqual(
      expect.arrayContaining([
        NORMAL_POINT_ID,
        CARD_NORMAL_ID,
        PREMIUM_CARD_BONUS_ID,
        BANK_CARD_ID,
      ]),
    );
    expect(sourcesOf(other)).toEqual([NORMAL_POINT_ID]);
  });

  test("a month cap line is drawn only for the months the item is on", () => {
    const months = [month(ACCOUNT, "2026-10", [BOOKS_SPU_ID]), month(ACCOUNT, "2026-11", [])];
    const withSpu = planWithSpu(plan(), months);
    const lines = capLines(withSpu, calculate(withSpu, []));
    expect(
      lines.filter((line) => line.benefit.id === BOOKS_SPU_ID).map((line) => line.period),
    ).toEqual(["2026-10"]);
  });
});

describe("plansUsingSpuMonth", () => {
  const crossing = plan({
    id: "f0000000-0000-4000-8000-000000000002",
    orders: [
      order("00000000-0000-4000-8000-000000000011", "2026-10-30"),
      order("00000000-0000-4000-8000-000000000012", "2026-11-01"),
      order("00000000-0000-4000-8000-000000000013", "2026-11-05"),
    ],
  });
  const octoberOnly = plan({
    id: "f0000000-0000-4000-8000-000000000003",
    period: { start: "2026-10-14", end: "2026-10-17" },
  });
  const empty = plan({
    id: "f0000000-0000-4000-8000-000000000004",
    period: { start: "2026-11-20", end: "2026-11-27" },
  });
  const otherAccount = plan({ id: "f0000000-0000-4000-8000-000000000005", accountId: OTHER });

  test("the plans of the account whose period or orders touch the month, with that month's orders", () => {
    expect(
      plansUsingSpuMonth([crossing, octoberOnly, empty, otherAccount], ACCOUNT, "2026-11").map(
        ({ plan, orders }) => [plan.id, orders],
      ),
    ).toEqual([
      [crossing.id, 2],
      [empty.id, 0],
    ]);
  });

  test("an order outside the period brings its month in", () => {
    const outside = plan({
      period: { start: "2026-10-25", end: "2026-10-31" },
      orders: [order("00000000-0000-4000-8000-000000000014", "2026-12-01")],
    });
    expect(plansUsingSpuMonth([outside], ACCOUNT, "2026-12").map(({ orders }) => orders)).toEqual([
      1,
    ]);
  });
});

describe("hasRakutenCardSpu", () => {
  test("is on when the month has the card's or 楽天銀行's items, carried or stored", () => {
    const months = [
      month(ACCOUNT, "2026-10", [CARD_NORMAL_ID]),
      month(ACCOUNT, "2026-12", [BOOKS_SPU_ID]),
      month(ACCOUNT, "2027-01", [BANK_SALARY_ID]),
    ];
    expect(hasRakutenCardSpu(months, ACCOUNT, "2026-10")).toBe(true);
    expect(hasRakutenCardSpu(months, ACCOUNT, "2026-11")).toBe(true);
    expect(hasRakutenCardSpu(months, ACCOUNT, "2026-12")).toBe(false);
    expect(hasRakutenCardSpu(months, ACCOUNT, "2027-01")).toBe(true);
    expect(hasRakutenCardSpu(months, OTHER, "2026-10")).toBe(false);
  });
});
