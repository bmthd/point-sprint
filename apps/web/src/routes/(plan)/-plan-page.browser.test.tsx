import {
  HeadContent,
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { expect, test } from "vite-plus/test";
import { render } from "vitest-browser-react";
import { pageTitle } from "#/page-head.ts";
import { createMemoryRepository } from "#/storage/memory-repository.ts";
import { PlanPage } from "./-plan-page.tsx";
import { PLAN, Providers, marathonPlan, shops } from "./-test-fixtures.tsx";

test("a loaded plan owns the document title", async () => {
  const plan = marathonPlan();
  const root = createRootRoute({
    component: () => (
      <>
        <HeadContent />
        <Outlet />
      </>
    ),
  });
  const route = createRoute({
    getParentRoute: () => root,
    path: "/plan",
    head: () => ({ meta: [{ title: pageTitle("プラン") }] }),
    component: () => <PlanPage id={PLAN} title={(name) => name} render={() => <p>loaded</p>} />,
  });
  const home = createRoute({
    getParentRoute: () => root,
    path: "/",
    head: () => ({ meta: [{ title: pageTitle("ホーム") }] }),
    component: () => <p>home</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([route, home]),
    history: createMemoryHistory({ initialEntries: ["/plan"] }),
  });
  const screen = await render(
    <Providers repository={createMemoryRepository({ plans: [plan], shops })}>
      <RouterProvider router={router} />
    </Providers>,
  );
  await expect.element(screen.getByText("loaded", { exact: true })).toBeVisible();
  expect(document.title).toBe(pageTitle(plan.name));
  await router.navigate({ to: "/" });
  await expect.element(screen.getByText("home", { exact: true })).toBeVisible();
  expect(document.title).toBe(pageTitle("ホーム"));
  expect(
    Array.from(document.querySelectorAll("title"), (title) => title.textContent),
  ).not.toContain(pageTitle(plan.name));
});
