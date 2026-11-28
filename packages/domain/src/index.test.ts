import { expect, test } from "vite-plus/test";
import * as domain from "./index.ts";

test("domain package loads", () => {
  expect(domain).toBeTypeOf("object");
});
