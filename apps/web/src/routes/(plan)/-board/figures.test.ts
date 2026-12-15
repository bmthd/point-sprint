import { expect, test } from "vite-plus/test";
import { type BoardFigures, compareFigures, diffText } from "./figures.ts";

const figures = (overrides: Partial<BoardFigures> = {}): BoardFigures => ({
  points: 2600,
  rate: 6.5,
  shops: 4,
  amount: 40000,
  capRemaining: 5800,
  ...overrides,
});

test("each figure says which plan has more, and by how much", () => {
  const rows = compareFigures(
    figures(),
    figures({ points: 3000, rate: 6.1, shops: 2, amount: 40000, capRemaining: 6400 }),
  );
  expect(rows).toEqual([
    { key: "points", here: 2600, there: 3000, diff: { kind: "less", by: 400 } },
    { key: "rate", here: 6.5, there: 6.1, diff: { kind: "more", by: 0.4 } },
    { key: "shops", here: 4, there: 2, diff: { kind: "more", by: 2 } },
    { key: "amount", here: 40000, there: 40000, diff: { kind: "same", by: 0 } },
    { key: "capRemaining", here: 5800, there: 6400, diff: { kind: "less", by: 600 } },
  ]);
});

test("the rate's difference is to one decimal, without a float's tail", () => {
  const [, rate] = compareFigures(figures({ rate: 8.6 }), figures({ rate: 8.3 }));
  expect(rate?.diff).toEqual({ kind: "more", by: 0.3 });
});

test("a figure one plan does not have has no difference", () => {
  const rows = compareFigures(
    figures({ rate: null, shops: null, capRemaining: null }),
    figures({ amount: 0 }),
  );
  expect(rows.map(({ key, diff }) => [key, diff?.kind ?? null])).toEqual([
    ["points", "same"],
    ["rate", null],
    ["shops", null],
    ["amount", "more"],
    ["capRemaining", null],
  ]);
});

test("the difference is told in words, with the figure's unit", () => {
  expect(diffText("points", { kind: "less", by: 400 })).toBe("このプランが 400P 少ない");
  expect(diffText("rate", { kind: "more", by: 0.4 })).toBe("このプランが 0.4% 高い");
  expect(diffText("rate", { kind: "less", by: 1 })).toBe("このプランが 1.0% 低い");
  expect(diffText("shops", { kind: "more", by: 2 })).toBe("このプランが 2店舗 多い");
  expect(diffText("amount", { kind: "more", by: 12000 })).toBe("このプランが ¥12,000 多い");
  expect(diffText("capRemaining", { kind: "same", by: 0 })).toBe("同じ");
  expect(diffText("shops", null)).toBe("比べられません");
});
