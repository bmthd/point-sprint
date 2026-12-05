import type { Plan } from "@workspaces/domain";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { createMemoryRepository } from "#/storage/memory-repository.ts";
import {
  makePlan,
  marathon,
  order,
  renderPlanHome,
  shops,
} from "#/routes/(plan)/-test-fixtures.tsx";

beforeEach(async () => {
  await page.viewport(390, 844);
  vi.useFakeTimers({ toFake: ["Date"] });
  // After the plan's event (10/4 to 10/9).
  vi.setSystemTime(new Date("2026-11-27T03:00:00Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });
});

const planOfEvent = (change: Partial<Plan> = {}): Plan => ({
  ...makePlan(structuredClone(marathon), [order(0)]),
  officialEventId: "marathon-2026-10",
  ...change,
});

const render = (plan: Plan) => renderPlanHome(createMemoryRepository({ shops, plans: [plan] }));

const carryOver = () => page.getByRole("button", { name: "別のイベントに引き継ぐ" });

test("a held plan of an ended event offers to carry it over, and opens the settings for it", async () => {
  const screen = await render(planOfEvent({ onHold: true }));
  await expect
    .element(page.getByRole("status").filter({ hasText: "このイベントは終わりました" }))
    .toBeVisible();
  await carryOver().click();
  await expect.poll(() => screen.router.state.location.pathname).toBe("/plan/settings");
  expect(screen.router.state.location.search).toEqual({ id: planOfEvent().id, focus: "event" });
});

test("on a wide screen, the settings open in the side panel with the card of the plan's event opened", async () => {
  await page.viewport(1470, 900);
  await render(planOfEvent({ onHold: true }));
  await carryOver().click();
  const panel = page.getByRole("dialog", { name: "プランの設定" });
  await expect
    .element(
      panel
        .getByRole("region", { name: "買いまわりと上限" })
        .getByRole("button", { name: /ショップ買いまわり|お買い物マラソン/ }),
    )
    .toHaveAttribute("aria-expanded", "true");
});

test("a plan that is not held, or whose event has not ended, is not offered to be carried over", async () => {
  await render(planOfEvent());
  await expect.element(page.getByRole("heading", { name: planOfEvent().name })).toBeVisible();
  await expect.element(carryOver()).not.toBeInTheDocument();

  await render(planOfEvent({ onHold: true, period: { start: "2026-11-20", end: "2026-11-27" } }));
  await expect.element(page.getByRole("heading", { name: planOfEvent().name })).toBeVisible();
  await expect.element(carryOver()).not.toBeInTheDocument();
});

test("a carry-over request opens the event card when the wide settings panel is already open", async () => {
  await page.viewport(1280, 900);
  const screen = await render(planOfEvent({ onHold: true }));
  await screen.router.navigate({
    to: "/plan",
    search: { id: planOfEvent().id, settings: true },
    state: { closesBack: true },
  });
  const panel = page.getByRole("dialog", { name: "プランの設定" });
  const toggle = panel
    .getByRole("region", { name: "買いまわりと上限" })
    .getByRole("button", { name: /ショップ買いまわり|お買い物マラソン/ });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  // The home requests the same URL while this card is already mounted.
  await screen.router.navigate({
    to: "/plan",
    search: { id: planOfEvent().id, settings: true, focus: "event" },
    state: { closesBack: true },
  });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(panel.getByRole("textbox", { name: "プランの名前" })).toBeInViewport();
  await expect
    .poll(() => screen.router.state.location.search)
    .toEqual({ id: planOfEvent().id, settings: true });
  expect(screen.router.state.location.state.closesBack).toBe(true);
});
