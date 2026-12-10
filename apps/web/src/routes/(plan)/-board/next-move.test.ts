import type { ShopAroundOutlook } from "@workspaces/domain";
import { expect, test } from "vite-plus/test";
import { nextMove, shopsToTop } from "./next-move.ts";

const row = (shops: number, remaining: number | null) => ({
  shops,
  rate: shops - 1,
  remainingTaxExcluded: remaining,
  remainingTaxIncludedApprox: remaining,
  points: 0,
});

/** A shop-around up to 10 shops at `shopCount`, its cap 50,000円 away at every tier. */
function outlook(shopCount: number, overrides: Partial<ShopAroundOutlook> = {}) {
  const first = Math.min(Math.max(shopCount, 1), 10);
  const value: ShopAroundOutlook = {
    benefitId: "marathon",
    shopCount,
    currentRate: Math.max(0, shopCount - 1),
    receivingBase: 10000,
    cap: 7000,
    rows: Array.from({ length: 11 - first }, (_, index) => row(first + index, 50000)),
    nextShop: shopCount < 10 ? { rateDelta: 1, pointsGain: 100 } : null,
  };
  return { ...value, ...overrides };
}

test("below the top tier, the next move is one more shop", () => {
  expect(nextMove(outlook(3))).toEqual({ kind: "one-more-shop", rateDelta: 1, pointsGain: 100 });
  expect(shopsToTop(outlook(3))).toBe(7);
});

test("below the top tier, one more shop that changes nothing is no move", () => {
  expect(nextMove(outlook(3, { nextShop: null }))).toBeNull();
});

test("at the top tier, the next move is the amount that fills the cap", () => {
  expect(nextMove(outlook(10))).toEqual({ kind: "fill-cap", amount: 50000 });
  expect(nextMove(outlook(12, { rows: [row(10, 1200)] }))).toEqual({
    kind: "fill-cap",
    amount: 1200,
  });
  expect(shopsToTop(outlook(12, { rows: [row(10, 0)] }))).toBe(0);
});

test("a filled cap, or one without a limit, is no move", () => {
  expect(nextMove(outlook(10, { rows: [row(10, 0)] }))).toBeNull();
  expect(nextMove(outlook(10, { rows: [row(10, null)], cap: null }))).toBeNull();
});

test("a plan without a shop-around has no move", () => {
  expect(nextMove(null)).toBeNull();
});
