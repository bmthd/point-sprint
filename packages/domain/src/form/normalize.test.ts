import * as v from "valibot";
import { expect, test } from "vite-plus/test";
import {
  DateInputSchema,
  NumberInputSchema,
  OptionalTextInputSchema,
  TextInputSchema,
  TypedDateInputSchema,
} from "./normalize.ts";

test("a number drops full-width forms, commas, spaces and its unit's signs", () => {
  expect(v.parse(NumberInputSchema("yen"), " ¥１１，０００ ")).toBe(11000);
  expect(v.parse(NumberInputSchema("yen"), "3,980円")).toBe(3980);
  expect(v.parse(NumberInputSchema("points"), "７，０００Ｐ")).toBe(7000);
  expect(v.parse(NumberInputSchema("points"), "7000ポイント")).toBe(7000);
  expect(v.parse(NumberInputSchema("rate"), "＋２．５倍")).toBe(2.5);
  expect(v.parse(NumberInputSchema("quantity"), "２個")).toBe(2);
  expect(v.parse(NumberInputSchema("yen"), "-1")).toBe(-1);
});

test("an empty number field is undefined, and text that is not a number is NaN", () => {
  expect(v.parse(NumberInputSchema("yen"), "　")).toBeUndefined();
  expect(v.parse(NumberInputSchema("yen"), "12a")).toBeNaN();
  // Only plain digits are read: not a hexadecimal or an exponent.
  expect(v.parse(NumberInputSchema("yen"), "0x10")).toBeNaN();
  expect(v.parse(NumberInputSchema("yen"), "1e3")).toBeNaN();
  // A sign belongs to its own unit only.
  expect(v.parse(NumberInputSchema("yen"), "3倍")).toBeNaN();
});

test("a date is made half-width, and an empty one is undefined", () => {
  expect(v.parse(DateInputSchema, " ２０２６-１０-０５ ")).toBe("2026-10-05");
  expect(v.parse(DateInputSchema, "")).toBeUndefined();
});

test("a typed day is read with slashes or hyphens, a 1-digit month and day, full-width too", () => {
  expect(v.parse(TypedDateInputSchema, "2026/11/20")).toBe("2026-11-20");
  expect(v.parse(TypedDateInputSchema, "2026-11-20")).toBe("2026-11-20");
  expect(v.parse(TypedDateInputSchema, "2026/1/5")).toBe("2026-01-05");
  expect(v.parse(TypedDateInputSchema, " ２０２６／１１／２０ ")).toBe("2026-11-20");
});

test("text that does not name a day that exists is undefined, never another day", () => {
  expect(v.parse(TypedDateInputSchema, "")).toBeUndefined();
  expect(v.parse(TypedDateInputSchema, "2026/1")).toBeUndefined();
  expect(v.parse(TypedDateInputSchema, "2026/2/30")).toBeUndefined();
  expect(v.parse(TypedDateInputSchema, "2025/2/29")).toBeUndefined();
  expect(v.parse(TypedDateInputSchema, "2024/2/29")).toBe("2024-02-29");
  expect(v.parse(TypedDateInputSchema, "2026/13/1")).toBeUndefined();
});

test("text loses the spaces around it", () => {
  expect(v.parse(TextInputSchema, " 近所の店 ")).toBe("近所の店");
  expect(v.parse(TextInputSchema, "  ")).toBe("");
  expect(v.parse(OptionalTextInputSchema, "  ")).toBeUndefined();
  // Text is not made half-width: a name keeps the letters it was typed with.
  expect(v.parse(TextInputSchema, "ＡＢＣ")).toBe("ＡＢＣ");
});
