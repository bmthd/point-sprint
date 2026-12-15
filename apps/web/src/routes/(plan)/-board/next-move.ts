import type { ShopAroundOutlook } from "@workspaces/domain";

/**
 * The one move the board suggests next. Below the top tier it is one more shop; at the top tier,
 * the tax-included amount (at 10%) that fills the shop-around's cap.
 */
export type NextMove =
  | { kind: "one-more-shop"; rateDelta: number; pointsGain: number }
  | { kind: "fill-cap"; amount: number };

/**
 * The next move from the plan's shop-around outlook, or `null` when there is none: the plan has no
 * shop-around, one more shop changes nothing, or the cap is filled or has no limit.
 */
export function nextMove(outlook: ShopAroundOutlook | null): NextMove | null {
  if (!outlook) return null;
  const top = outlook.rows.at(-1)?.shops;
  if (top === undefined) return null;
  if (outlook.shopCount < top) {
    return outlook.nextShop ? { kind: "one-more-shop", ...outlook.nextShop } : null;
  }
  const amount = outlook.rows.at(-1)?.remainingTaxIncludedApprox ?? null;
  return amount === null || amount <= 0 ? null : { kind: "fill-cap", amount };
}

/** How many more shops reach the top tier of the shop-around; 0 once it is reached. */
export function shopsToTop(outlook: ShopAroundOutlook): number {
  const top = outlook.rows.at(-1)?.shops ?? outlook.shopCount;
  return Math.max(0, top - outlook.shopCount);
}
