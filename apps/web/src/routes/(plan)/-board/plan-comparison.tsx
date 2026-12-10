import { type Plan, deepEqual } from "@workspaces/domain";
import {
  Box,
  Card,
  Field,
  Heading,
  List,
  NativeSelect,
  Text,
  VisuallyHidden,
  dataAttr,
} from "@workspaces/ui";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { useId, useState } from "react";
import { calculatedPlanAtom, planAtom, planResultAtom } from "#/state/derived.ts";
import { plansAtom } from "#/state/query-atoms.ts";
import {
  type BoardFigures,
  type FigureKey,
  type FigureRow,
  boardFigures,
  compareFigures,
  diffText,
  figureText,
} from "./figures.ts";

const LABELS: Record<FigureKey, string> = {
  points: "獲得予定",
  rate: "実質還元率",
  shops: "店舗数",
  amount: "合計金額",
  capRemaining: "上限までの残り",
};

/** The value columns are as wide in the header as in every row, so they line up. */
const COLUMNS = "minmax(0, 1fr) 5.5rem 5.5rem";

function FigureListRow({ row }: { row: FigureRow }) {
  const value = (value: number | null) => (value === null ? "—" : figureText(row.key, value));
  return (
    <List.Item
      display="grid"
      gridTemplateColumns={COLUMNS}
      columnGap="sm"
      rowGap="0.5"
      alignItems="baseline"
      py="sm"
      borderTopWidth="1px"
      _first={{ borderTopWidth: "0" }}
    >
      <Text as="span" fontSize="sm" fontWeight="medium">
        {LABELS[row.key]}
      </Text>
      <Text as="span" textAlign="end" fontWeight="bold">
        <VisuallyHidden>このプラン </VisuallyHidden>
        {value(row.here)}
      </Text>
      <Text as="span" textAlign="end" color="fg.muted">
        <VisuallyHidden>比べるプラン </VisuallyHidden>
        {value(row.there)}
      </Text>
      <Text
        as="span"
        gridColumn="1 / -1"
        data-same={dataAttr(row.diff?.kind !== "more" && row.diff?.kind !== "less")}
        fontSize="xs"
        fontWeight="bold"
        color="fg.emphasized"
        css={{ "&[data-same]": { fontWeight: "normal", color: "fg.muted" } }}
      >
        {diffText(row.key, row.diff)}
      </Text>
    </List.Item>
  );
}

/** Both plans' figures, one row each, with how this plan differs. */
function FigureList({ here, there }: { here: BoardFigures; there: BoardFigures }) {
  return (
    <Box fontVariantNumeric="tabular-nums">
      <Box
        aria-hidden="true"
        display="grid"
        gridTemplateColumns={COLUMNS}
        columnGap="sm"
        pb="xs"
        borderBottomWidth="1px"
        fontSize="xs"
        color="fg.muted"
      >
        <span />
        <Text as="span" textAlign="end">
          このプラン
        </Text>
        <Text as="span" textAlign="end">
          比べるプラン
        </Text>
      </Box>
      <List.Root gap="0" aria-label="このプランと比べるプランの数値">
        {compareFigures(here, there).map((row) => (
          <FigureListRow key={row.key} row={row} />
        ))}
      </List.Root>
    </Box>
  );
}

/** The figures of a plan, or none while it or its calculation is not there. */
function usePlanFigures(planId: string): BoardFigures | undefined {
  const plan = useAtomValue(planAtom(planId));
  const calculated = useAtomValue(calculatedPlanAtom(planId));
  const result = useAtomValue(planResultAtom(planId));
  return plan && result ? boardFigures(plan, calculated, result) : undefined;
}

function Comparison({ planId, otherId }: { planId: string; otherId: string }) {
  const here = usePlanFigures(planId);
  const there = usePlanFigures(otherId);
  return here && there ? <FigureList here={here} there={there} /> : null;
}

/**
 * Another saved plan beside this one, on the conclusion's figures. Only to read: the other plan is
 * changed on its own board or plan.
 */
export function PlanComparison({ planId }: { planId: string }) {
  const plans = useAtomValue(selectAtom(plansAtom, recentPlanNames, deepEqual));
  const others = plans.filter((plan) => plan.id !== planId);
  const [chosen, setChosen] = useState("");
  const headingId = useId();
  // A plan deleted while chosen is no longer there to compare with.
  const otherId = others.some((plan) => plan.id === chosen) ? chosen : "";

  return (
    <Card.Root as="section" aria-labelledby={headingId}>
      <Card.Body alignItems="stretch" gap="3">
        <Heading as="h2" id={headingId} fontSize="md">
          プランを比べる
        </Heading>
        {others.length === 0 ? (
          <Text fontSize="sm" color="fg.muted">
            ほかのプランがないため、比べられません。
          </Text>
        ) : (
          <>
            <Field.Root label="比べるプラン">
              <NativeSelect.Root
                size="lg"
                value={otherId}
                onChange={(event) => setChosen(event.currentTarget.value)}
              >
                <option value="">選ばない</option>
                {others.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </NativeSelect.Root>
            </Field.Root>
            {otherId === "" ? null : <Comparison planId={planId} otherId={otherId} />}
          </>
        )}
      </Card.Body>
    </Card.Root>
  );
}

/** The plans' names, the one changed last first, as the plan's menu lists them. */
const recentPlanNames = (plans: Plan[]) =>
  [...plans]
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .map(({ id, name }) => ({ id, name }));
