import { type CalculationResult, type CapLine, type Plan, capLines } from "@workspaces/domain";
import { grouped, yen } from "#/ui/format.ts";
import { countedAmount } from "#/routes/(plan)/-plan-home/summary-card.tsx";

/** The shop-around's cap line, as the plan's 「上限までの残り」 has it; none without a shop-around. */
export function shopAroundCapLine(
  calculated: Plan | undefined,
  result: CalculationResult,
): CapLine | undefined {
  const outlook = result.shopAroundOutlook;
  if (!outlook || !calculated) return undefined;
  return capLines(calculated, result).find((line) => line.benefit.id === outlook.benefitId);
}

/** The figures of the conclusion card, the axes two plans are compared on. */
export type BoardFigures = {
  /** 獲得予定. */
  points: number;
  /** 実質還元率 in percent to one decimal; `null` with nothing bought. */
  rate: number | null;
  /** 店舗数 of the shop-around; `null` without one. */
  shops: number | null;
  /** 合計金額 of the counted orders, tax included. */
  amount: number;
  /** Points left to the shop-around's cap; `null` without a capped shop-around. */
  capRemaining: number | null;
};

export type FigureKey = keyof BoardFigures;

/** The figures in the order the comparison lists them. */
export const FIGURE_KEYS: readonly FigureKey[] = [
  "points",
  "rate",
  "shops",
  "amount",
  "capRemaining",
];

/** The plan's figures, read from its calculation. */
export function boardFigures(
  plan: Plan,
  calculated: Plan | undefined,
  result: CalculationResult,
): BoardFigures {
  const amount = countedAmount(plan);
  return {
    points: result.total,
    rate: amount === 0 ? null : Number(((result.total / amount) * 100).toFixed(1)),
    shops: result.shopAroundOutlook?.shopCount ?? null,
    amount,
    capRemaining: shopAroundCapLine(calculated, result)?.remaining ?? null,
  };
}

/** Which plan has more of a figure, and by how much: always a number, so not told by color. */
export type FigureDiff = { kind: "more" | "less" | "same"; by: number };

/** One figure of both plans and how this plan differs; no difference when either has none. */
export type FigureRow = {
  key: FigureKey;
  here: number | null;
  there: number | null;
  diff: FigureDiff | null;
};

function diffOf(key: FigureKey, here: number | null, there: number | null): FigureDiff | null {
  if (here === null || there === null) return null;
  // The rate is to one decimal; rounded again so a float's tail is not a difference.
  const delta = key === "rate" ? Math.round((here - there) * 10) / 10 : here - there;
  if (delta === 0) return { kind: "same", by: 0 };
  return { kind: delta > 0 ? "more" : "less", by: Math.abs(delta) };
}

/** Each figure of this plan (`here`) beside the other plan's (`there`), and the difference. */
export function compareFigures(here: BoardFigures, there: BoardFigures): FigureRow[] {
  return FIGURE_KEYS.map((key) => ({
    key,
    here: here[key],
    there: there[key],
    diff: diffOf(key, here[key], there[key]),
  }));
}

/** A figure with its unit. */
export function figureText(key: FigureKey, value: number) {
  switch (key) {
    case "points":
    case "capRemaining":
      return `${grouped(value)}P`;
    case "rate":
      return `${value.toFixed(1)}%`;
    case "shops":
      return `${value}店舗`;
    case "amount":
      return yen(value);
  }
}

/** 「このプランが 400P 少ない」: which plan has more, in words, so it is not told by color. */
export function diffText(key: FigureKey, diff: FigureDiff | null) {
  if (!diff) return "比べられません";
  if (diff.kind === "same") return "同じ";
  const [more, less] = key === "rate" ? ["高い", "低い"] : ["多い", "少ない"];
  return `このプランが ${figureText(key, diff.by)} ${diff.kind === "more" ? more : less}`;
}
