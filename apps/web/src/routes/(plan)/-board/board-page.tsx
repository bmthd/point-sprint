import { Box, Heading, Text, VStack, useBreakpointValue } from "@workspaces/ui";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { useState } from "react";
import type { Plan } from "@workspaces/domain";
import { planAtom } from "#/state/derived.ts";
import { OrderEditor } from "#/routes/(plan)/-order-editor/order-editor.tsx";
import { PlanPage } from "#/routes/(plan)/-plan-page.tsx";
import { AddForm } from "./add-form.tsx";
import { BoardOrderList } from "./board-order-list.tsx";
import { ConclusionCard } from "./conclusion-card.tsx";

function Board({ planId }: { planId: string }) {
  const name = useAtomValue(selectAtom(planAtom(planId), planName));
  // Wider than the `lg` breakpoint, the conclusion is a column to the right of the orders.
  const wide = useBreakpointValue({ base: true, lg: false });
  const [editing, setEditing] = useState<string>();

  return (
    <>
      <Box
        as="main"
        maxW="1280px"
        mx="auto"
        display="grid"
        gridTemplateColumns={{ base: "minmax(0, 1fr) 360px", lg: "minmax(0, 1fr)" }}
        alignItems="start"
        gap={{ base: "lg", lg: "md" }}
        px={{ base: "lg", lg: "md" }}
        pt={{ base: "lg", lg: "md" }}
        pb="8"
      >
        <Box gridColumn="1 / -1">
          <Heading as="h1" fontSize="md" lineClamp={1}>
            作戦ボード
            <Text as="span" fontWeight="normal" fontSize="sm" color="fg.muted" ms="sm">
              {name}
            </Text>
          </Heading>
        </Box>
        {/* On one column the conclusion comes first; on two it is the right column, kept in view. */}
        <Box
          gridColumn={{ base: "2", lg: "1" }}
          gridRow="2"
          position={{ base: "sticky", lg: "static" }}
          top="md"
        >
          <ConclusionCard planId={planId} />
        </Box>
        <VStack gap="md" alignItems="stretch" gridColumn="1" gridRow={{ base: "2", lg: "3" }}>
          <AddForm planId={planId} />
          <BoardOrderList planId={planId} onEdit={setEditing} />
        </VStack>
      </Box>
      {/* The shop and the rest of an order are changed in the plan's order editor. */}
      <OrderEditor
        planId={planId}
        target={editing}
        layout={wide ? "dialog" : "sheet"}
        onClose={() => setEditing(undefined)}
      />
    </>
  );
}

/** The plan's board at `/board?id=`: the same plan and calculation as `/plan?id=`. */
export function BoardPage({ id }: { id: string | undefined }) {
  return (
    <PlanPage
      id={id}
      title={(name) => `${name}の作戦ボード`}
      render={(planId) => <Board planId={planId} />}
    />
  );
}

const planName = (plan: Plan | undefined) => plan?.name;
