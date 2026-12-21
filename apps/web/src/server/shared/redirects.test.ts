import { expect, test } from "vite-plus/test";
import { redirectResponse } from "./redirects.ts";

test("an old guide URL redirects permanently to the guide that replaced it", () => {
  const response = redirectResponse(
    new Request("https://point-sprint.bmth.dev/guides/marathon-points"),
  );
  expect(response?.status).toBe(301);
  expect(response?.headers.get("location")).toBe(
    "https://point-sprint.bmth.dev/guides/how-much-to-buy",
  );
});

test("the trailing-slash form redirects too", () => {
  const response = redirectResponse(
    new Request("https://point-sprint.bmth.dev/guides/marathon-points/"),
  );
  expect(response?.status).toBe(301);
  expect(response?.headers.get("location")).toBe(
    "https://point-sprint.bmth.dev/guides/how-much-to-buy",
  );
});

test("other URLs are not redirected", () => {
  expect(redirectResponse(new Request("https://point-sprint.bmth.dev/marathon"))).toBeUndefined();
  expect(redirectResponse(new Request("https://point-sprint.bmth.dev/"))).toBeUndefined();
});
