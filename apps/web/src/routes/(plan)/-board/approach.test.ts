import type { ShopAroundOutlook } from "@workspaces/domain";
import { describe, expect, test } from "vite-plus/test";
import { capApproach, shopApproach } from "./approach.ts";

describe("capApproach", () => {
  test("far while more than a fifth of the cap is left", () => {
    expect(capApproach({ cap: 7000, remaining: 7000 })).toBe("far");
    expect(capApproach({ cap: 7000, remaining: 1401 })).toBe("far");
  });

  test("near with a fifth of the cap or less left", () => {
    expect(capApproach({ cap: 7000, remaining: 1400 })).toBe("near");
    expect(capApproach({ cap: 7000, remaining: 1 })).toBe("near");
  });

  test("reached once nothing is left", () => {
    expect(capApproach({ cap: 7000, remaining: 0 })).toBe("reached");
  });
});

/** A shop-around up to 10 shops at `shopCount`. */
const outlook = (shopCount: number): ShopAroundOutlook => ({
  benefitId: "marathon",
  shopCount,
  currentRate: Math.max(0, shopCount - 1),
  receivingBase: 10000,
  cap: 7000,
  rows: [{ shops: 10, rate: 9, remainingTaxExcluded: 0, remainingTaxIncludedApprox: 0, points: 0 }],
  nextShop: null,
});

describe("shopApproach", () => {
  test("far with more than two shops left to the top tier", () => {
    expect(shopApproach(outlook(1))).toBe("far");
    expect(shopApproach(outlook(7))).toBe("far");
  });

  test("near with one or two shops left", () => {
    expect(shopApproach(outlook(8))).toBe("near");
    expect(shopApproach(outlook(9))).toBe("near");
  });

  test("reached at the top tier and past it", () => {
    expect(shopApproach(outlook(10))).toBe("reached");
    expect(shopApproach(outlook(12))).toBe("reached");
  });
});
