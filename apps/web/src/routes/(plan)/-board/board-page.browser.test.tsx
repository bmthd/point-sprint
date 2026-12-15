import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import type { Plan, Shop } from "@workspaces/domain";
import { expect, test } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { cleanup, render } from "vitest-browser-react";
import { createMemoryRepository } from "#/storage/memory-repository.ts";
import { PLAN, Providers, marathonPlan, order, shopId } from "#/routes/(plan)/-test-fixtures.tsx";
import { BoardPage } from "./board-page.tsx";

const OTHER_PLAN = "f0000000-0000-4000-8000-00000000000b";

const shops: Shop[] = Array.from({ length: 10 }, (_, index) => ({
  id: shopId(index),
  channel: "rakuten-ichiba",
  name: `ショップ${index}`,
  tags: [],
  updatedAt: "2026-10-05T00:00:00.000Z",
}));

const shopsPlan = (count: number) =>
  marathonPlan(Array.from({ length: count }, (_, index) => order(index)));

async function renderBoard(plans: Plan[]) {
  await cleanup();
  const repository = createMemoryRepository({ shops, plans });
  const root = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/board",
        component: () => <BoardPage id={PLAN} />,
      }),
      createRoute({ getParentRoute: () => root, path: "/spu", component: () => <h1>SPU</h1> }),
    ]),
    history: createMemoryHistory({ initialEntries: [`/board?id=${PLAN}`] }),
  });
  const screen = await render(
    <Providers repository={repository}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return Object.assign(screen, { router });
}

const conclusion = () => page.getByRole("region", { name: "結論" });

test("far from the limits, the conclusion has no badge", async () => {
  await renderBoard([shopsPlan(4)]);
  await expect.element(conclusion()).toMatchTextContent("4店舗を買い回り中");
  await expect.element(conclusion()).not.toMatchTextContent("上限まであと少し");
  await expect.element(conclusion()).not.toMatchTextContent("上限に到達");
});

test("near the top tier, the shops say so in words", async () => {
  await renderBoard([shopsPlan(8)]);
  const shopsSection = conclusion().getByRole("region", { name: "店舗数" });
  await expect.element(shopsSection).toMatchTextContent("上限まであと少し");
  await expect.element(shopsSection.getByRole("img")).toHaveAttribute("data-near");
});

test("at the top tier and the cap, both say so and the next move says the cap is filled", async () => {
  // 10 shops of ¥10,000 before tax at +9倍 is 9,000P, over the 7,000P cap.
  await renderBoard([shopsPlan(10)]);
  const shopsSection = conclusion().getByRole("region", { name: "店舗数" });
  const cap = conclusion().getByRole("region", { name: "ショップ買いまわりの上限" });
  await expect.element(shopsSection).toMatchTextContent("上限に到達");
  await expect.element(cap).toMatchTextContent("上限に到達");
  await expect.element(cap).toHaveAttribute("data-complete");
  await expect.element(cap).not.toMatchTextContent("あと");
  await expect
    .element(conclusion().getByRole("region", { name: "次の一手" }))
    .toMatchTextContent("買い回りの特典は上限に届きました");
});

test("another saved plan is compared on the conclusion's figures, in words", async () => {
  const other: Plan = {
    ...shopsPlan(2),
    id: OTHER_PLAN,
    name: "B案",
    updatedAt: "2026-10-06T00:00:00.000Z",
  };
  const screen = await renderBoard([shopsPlan(4), other]);
  const comparison = screen.getByRole("region", { name: "プランを比べる" });
  await comparison.getByRole("combobox", { name: "比べるプラン" }).selectOptions("B案");

  const rows = comparison.getByRole("listitem");
  await expect.element(rows).toHaveLength(5);
  await expect.element(rows.nth(2)).toMatchTextContent("店舗数");
  await expect.element(rows.nth(2)).toMatchTextContent("このプランが 2店舗 多い");
  await expect.element(rows.nth(3)).toMatchTextContent("このプランが ¥22,000 多い");
  // The other plan is only read: nothing on the board changes it.
  await expect.element(comparison.getByRole("button")).not.toBeInTheDocument();
});

test("with no other plan, there is nothing to compare with", async () => {
  const screen = await renderBoard([shopsPlan(4)]);
  await expect
    .element(screen.getByRole("region", { name: "プランを比べる" }))
    .toMatchTextContent("ほかのプランがないため、比べられません。");
});

test("the SPU is read from the month's shared SPU and opens its page from the board", async () => {
  const screen = await renderBoard([shopsPlan(4)]);
  const spu = screen.getByRole("region", { name: "SPU" });
  await spu.getByRole("link", { name: /10月の SPU/ }).click();
  await expect.element(screen.getByRole("heading", { name: "SPU" })).toBeVisible();
  expect(screen.router.state.location.search).toEqual({ month: "2026-10" });
  expect(screen.router.state.location.state.spuFrom).toEqual({ planId: PLAN, board: true });
});
