import { createFileRoute } from "@tanstack/react-router";
import { BoardPage } from "./-board/board-page.tsx";
import { PlanSearchSchema } from "./-plan-search.ts";
import { pageHead } from "#/page-head.ts";

export const Route = createFileRoute("/(plan)/board")({
  head: () =>
    pageHead({
      path: "/board",
      title: "作戦ボード",
      description:
        "お買い物マラソンの注文を足し引きしながら、獲得できるポイントと次の一手をその場で確かめます。",
      noindex: true,
    }),
  validateSearch: PlanSearchSchema,
  component: BoardRoute,
});

function BoardRoute() {
  const { id } = Route.useSearch();
  return <BoardPage id={id} />;
}
