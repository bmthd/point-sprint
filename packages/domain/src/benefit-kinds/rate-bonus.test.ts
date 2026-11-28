import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import { rateBonus } from "./rate-bonus.ts";

test("default params parse", () => {
  expect(v.parse(rateBonus.paramsSchema, { rate: 1 }).roundingUnit).toBe("item");
});
