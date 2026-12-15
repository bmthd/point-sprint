import { accountIdOf, spuIdsIn, spuMonthsOfPlan } from "@workspaces/domain";
import { Card, ChevronRightIcon, Heading, List, Text } from "@workspaces/ui";
import { useAtomValue } from "jotai";
import { useId } from "react";
import { accountSettingsAtom, planAtom } from "#/state/derived.ts";
import { spuMonthsAtom } from "#/state/query-atoms.ts";
import { rounded } from "#/ui/format.ts";
import { RouterButton } from "#/ui/router-link.tsx";
import { monthText } from "#/routes/(plan)/-warnings.tsx";
import { spuPageFromPlan } from "#/routes/(plan)/-spu-month/spu-from.ts";
import { spuMonthRate } from "#/routes/(plan)/-spu-month/spu-month-editor.tsx";

/**
 * The SPU of each month of the plan, as the plan lists them. The SPU is the account's for the
 * month, shared by every plan, so the board only reads it; each month opens its SPU page, which
 * goes back to the board.
 */
export function BoardSpu({ planId }: { planId: string }) {
  const plan = useAtomValue(planAtom(planId));
  const settings = useAtomValue(accountSettingsAtom);
  const stored = useAtomValue(spuMonthsAtom);
  const headingId = useId();
  if (!plan) return null;
  const accountId = accountIdOf(plan, settings);
  // The page is for the plan's account only once the user tells accounts apart, as from the plan.
  const account = settings.enabled ? accountId : undefined;

  return (
    <Card.Root as="section" aria-labelledby={headingId}>
      <Card.Body alignItems="stretch" gap="sm">
        <Heading as="h2" id={headingId} fontSize="md">
          SPU
        </Heading>
        <Text fontSize="xs" color="fg.muted">
          月ごとの SPU は、すべてのプランで共通です。
        </Text>
        <List.Root gap="0">
          {spuMonthsOfPlan(plan).map((month) => (
            <List.Item key={month}>
              <RouterButton
                {...spuPageFromPlan(planId, month, account, "board")}
                variant="ghost"
                colorScheme="gray"
                size="lg"
                w="full"
                px="2"
                justifyContent="space-between"
                endIcon={<ChevronRightIcon />}
              >
                <Text as="span">{monthText(month)}の SPU</Text>
                <Text as="b" ms="auto" fontVariantNumeric="tabular-nums">
                  {rounded(spuMonthRate(spuIdsIn(stored, accountId, month)))}倍
                </Text>
              </RouterButton>
            </List.Item>
          ))}
        </List.Root>
      </Card.Body>
    </Card.Root>
  );
}
