import { Box, Flex, Heading, Text, VStack, useBreakpointValue } from "@workspaces/ui";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { useState } from "react";
import type { Plan } from "@workspaces/domain";
import { planAtom } from "#/state/derived.ts";
import { OrderEditor } from "#/routes/(plan)/-order-editor/order-editor.tsx";
import { PlanPage } from "#/routes/(plan)/-plan-page.tsx";
import { AddForm } from "./add-form.tsx";
import { BoardOrderList } from "./board-order-list.tsx";
import { BoardSpu } from "./board-spu.tsx";
import { ConclusionCard } from "./conclusion-card.tsx";
import { PlanComparison } from "./plan-comparison.tsx";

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
        {/*
          On two columns the conclusion, the comparison and the SPU are the right column, kept in
          view and scrolled on their own when taller than the screen. On one column the conclusion
          comes first, then the orders, then the rest.
        */}
        <Flex
          direction="column"
          gap="md"
          gridColumn="2"
          gridRow="2"
          position="sticky"
          top="md"
          maxH="calc(100dvh - {spaces.md} * 2)"
          overflowY="auto"
          overscrollBehavior="contain"
          // Room for the cards' shadows and focus rings inside the scrolled column.
          p="xs"
          m="-1"
          display={{ base: "flex", lg: "contents" }}
        >
          <Box gridRow={{ lg: "2" }}>
            <ConclusionCard planId={planId} />
          </Box>
          <VStack gap="md" alignItems="stretch" gridColumn={{ lg: "1" }} gridRow={{ lg: "4" }}>
            <PlanComparison planId={planId} />
            <BoardSpu planId={planId} />
          </VStack>
        </Flex>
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
