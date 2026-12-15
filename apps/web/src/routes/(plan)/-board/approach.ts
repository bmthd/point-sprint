import type { CapLine, ShopAroundOutlook } from "@workspaces/domain";
import { shopsToTop } from "./next-move.ts";

/** How close a limit is: far from it, nearly there, or reached. */
export type Approach = "far" | "near" | "reached";

/** A cap is nearly filled once what is left of it is this share of the cap or less. */
export const NEAR_CAP_SHARE = 0.2;

/** The top tier of the shop-around is near once this many shops or fewer are left to it. */
export const NEAR_SHOPS = 2;

/** How close the cap is, from the points left of it as the plan's 「上限までの残り」 has them. */
export function capApproach({ cap, remaining }: Pick<CapLine, "cap" | "remaining">): Approach {
  if (remaining <= 0) return "reached";
  return remaining <= cap * NEAR_CAP_SHARE ? "near" : "far";
}

/** How close the top tier of the shop-around is, from the shops left to it. */
export function shopApproach(outlook: ShopAroundOutlook): Approach {
  const left = shopsToTop(outlook);
  if (left === 0) return "reached";
  return left <= NEAR_SHOPS ? "near" : "far";
}
