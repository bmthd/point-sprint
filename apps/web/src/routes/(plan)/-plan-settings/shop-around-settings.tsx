import {
  type Benefit,
  type Plan,
  isTwoShopCampaign,
  deepEqual,
  END_BEFORE_START,
  START_AFTER_END,
  DateSchema,
  PointsSchema,
} from "@workspaces/domain";

import { Box, Flex, Button, Card, Text, useBoolean, mergeRefs } from "@workspaces/ui";
import { selectAtom } from "jotai/utils";

import { useAtomValue, useSetAtom } from "jotai";
import { useId, useMemo, useRef } from "react";
import { planAtom } from "#/state/derived.ts";
import * as v from "valibot";
import { grouped, rateText } from "#/ui/format.ts";
import { updateBenefitAtom } from "#/state/plan-operations.ts";
import { ExpandChevronIcon } from "#/routes/(plan)/-expand-chevron-icon.tsx";
import { CommitField } from "#/routes/(plan)/-form/commit-field.tsx";
import { CommitDatePicker } from "#/routes/(plan)/-date-picker-field.tsx";

import { officialEventsAtom } from "#/routes/-official-events.ts";
import { isAddedCampaign } from "./campaign-toggles.tsx";
import { useDeleteCampaign } from "./delete-campaign.tsx";
import { EventPlanFields, isEventBenefit, useEventChangeRequest } from "./event-attacher.tsx";
import { useSaveSettingsChange, whenText } from "./settings-shared.ts";

type ShopAroundBenefit = Extract<Benefit, { kind: "shop-around" }>;

/**
 * The plan's first shop-around benefit, the one the calculation's outlook follows. A 2ショップ購入
 * is a campaign of its own days, among the campaigns.
 */
export function shopAroundOf(plan: Plan) {
  return plan.benefits.find(
    (benefit): benefit is ShopAroundBenefit =>
      benefit.kind === "shop-around" && !isTwoShopCampaign(benefit),
  );
}

const CapSchema = PointsSchema("獲得上限");

/** One line about the shop-around: when, the highest rate and the cap. */
function summaryOf(benefit: ShopAroundBenefit, period: { start: string; end: string }) {
  const maxRate = Math.max(...benefit.params.tiers.map((tier) => tier.rate));
  const cap = benefit.params.cap;
  return [
    whenText(benefit.conditions.dateRule ?? { type: "range", ...period }),
    `最大 ${rateText(maxRate)}`,
    cap === undefined ? "上限なし" : `上限 ${grouped(cap)}P`,
  ].join("・");
}

/** 「買いまわりと上限」: a one-line summary that opens to override its period and cap. */
const shopAroundSection = (plan: Plan | undefined) => {
  const benefit = plan ? shopAroundOf(plan) : undefined;
  return { benefitId: benefit?.id, event: !!plan && !!benefit && isEventBenefit(plan, benefit) };
};

export function ShopAroundSettings({ planId }: { planId: string }) {
  const { benefitId, event } = useAtomValue(
    selectAtom(planAtom(planId), shopAroundSection, deepEqual),
  );
  const [open, { on, toggle }] = useBoolean();
  const sectionRef = useRef<HTMLElement>(null);
  const deletion = useDeleteCampaign(planId, sectionRef);
  const eventRequest = useEventChangeRequest(planId, event, on);
  const cardRef = useMemo(() => mergeRefs(sectionRef, eventRequest), [sectionRef, eventRequest]);

  return (
    <Card.Root
      as="section"
      ref={cardRef}
      tabIndex={-1}
      aria-label="買いまわりと上限"
      overflow="hidden"
    >
      {benefitId ? (
        <ShopAroundEditor
          planId={planId}
          benefitId={benefitId}
          open={open}
          onToggle={toggle}
          onDelete={() => deletion.ask(benefitId)}
        />
      ) : (
        <Text px="4" py="3" fontSize="sm" color="fg.muted">
          このプランに買いまわりはありません。プリセットのない回は、キャンペーンの「＋
          買いまわり（手動）」で作れます。
        </Text>
      )}
      {deletion.dialog}
    </Card.Root>
  );
}

function ShopAroundEditor({
  planId,
  benefitId,
  open,
  onToggle,
  onDelete,
}: {
  planId: string;
  benefitId: string;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const plan = useAtomValue(selectAtom(planAtom(planId), benefitContext, deepEqual));
  const benefit = useAtomValue(selectAtom(planAtom(planId), benefitById(benefitId), deepEqual));
  const updateBenefit = useSetAtom(updateBenefitAtom);
  const save = useSaveSettingsChange(planId);
  const panelId = useId();
  const events = useAtomValue(officialEventsAtom);
  if (!plan || benefit?.kind !== "shop-around") return null;
  const added = isAddedCampaign(plan, benefit);
  // The benefit's own label until the events load, or when the event is no longer served.
  const name = events.find((event) => event.id === plan.officialEventId)?.name ?? benefit.label;
  const rule = benefit.conditions.dateRule;
  const period = rule?.type === "range" ? { start: rule.start, end: rule.end } : plan.period;
  const change = (next: (current: ShopAroundBenefit) => ShopAroundBenefit) => {
    const operation = updateBenefit({
      planId: plan.id,
      benefitId: benefit.id,
      change: (current) => (current.kind === "shop-around" ? next(current) : current),
    });
    save(operation);
    return operation;
  };
  /**
   * Changes one end of the period. The other end is read from the benefit as it is when the change
   * is applied, so two dates committed one right after the other both stay.
   */
  const withPeriod = (edited: { start: string } | { end: string }) =>
    change((current) => {
      const currentRule = current.conditions.dateRule;
      const base = currentRule?.type === "range" ? currentRule : plan.period;
      return {
        ...current,
        conditions: {
          ...current.conditions,
          dateRule: { type: "range", start: base.start, end: base.end, ...edited },
        },
      };
    });

  return (
    <>
      {/* The summary takes two lines, so the row grows with it instead of the button's fixed height. */}
      <Button
        variant="ghost"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        w="full"
        h="auto"
        _expanded={{ roundedBottom: "0" }}
        py="3"
        gap="3"
        textAlign="start"
        whiteSpace="normal"
        lineHeight="moderate"
      >
        <Flex as="span" flex="1" direction="column" gap="0.5" minW="0">
          <Text as="span" fontSize="md" fontWeight="bold">
            {name}
          </Text>
          <Text as="span" fontSize="xs" color="fg.muted" fontVariantNumeric="tabular-nums">
            {summaryOf(benefit, period)}
          </Text>
        </Flex>
        <Text as="span" fontSize="sm" color="primary.fg">
          変更
        </Text>
        <ExpandChevronIcon open={open} />
      </Button>
      {open ? (
        <Flex
          id={panelId}
          borderTopWidth="1px"
          borderColor="border"
          px="4"
          pt="3"
          pb="4"
          direction="column"
          gap="2.5"
        >
          {isEventBenefit(plan, benefit) ? <EventPlanFields planId={planId} /> : null}
          <Box
            display="grid"
            gridTemplateColumns="repeat(2, minmax(0, 1fr))"
            alignItems="start"
            gap="2"
          >
            <CommitDatePicker
              key={`start:${period.start}:${period.end}`}
              label="開始日"
              initial={period.start}
              schema={v.pipe(
                DateSchema("開始日"),
                v.check((start) => start <= period.end, START_AFTER_END),
              )}
              period={plan.period}
              onCommit={(start) => withPeriod({ start })}
            />
            <CommitDatePicker
              key={`end:${period.start}:${period.end}`}
              label="終了日"
              initial={period.end}
              schema={v.pipe(
                DateSchema("終了日"),
                v.check((end) => end >= period.start, END_BEFORE_START),
              )}
              period={plan.period}
              onCommit={(end) => withPeriod({ end })}
            />
          </Box>
          <CommitField
            key={`cap:${benefit.params.cap ?? ""}`}
            label="獲得上限"
            initial={benefit.params.cap === undefined ? "" : grouped(benefit.params.cap)}
            schema={CapSchema}
            inputMode="numeric"
            align="end"
            placeholder="ポイント"
            onCommit={(cap) =>
              change((current) => ({ ...current, params: { ...current.params, cap } }))
            }
          />
          <Text fontSize="xs" color="fg.muted">
            {added
              ? "開催回に合わせて期間と上限を入れてください。"
              : "公式イベントのプリセットから作成。開催回で違うときは上書きできます。"}
            Enter か、欄の外を押すと保存します。
          </Text>
          {added ? (
            <Button
              variant="outline"
              colorScheme="danger"
              onClick={onDelete}
              alignSelf="flex-start"
            >
              この買いまわりを削除
            </Button>
          ) : null}
        </Flex>
      ) : null}
    </>
  );
}

const benefitContext = (plan: Plan | undefined) =>
  plan ? { id: plan.id, period: plan.period, officialEventId: plan.officialEventId } : undefined;
const benefitById = (benefitId: string) => (plan: Plan | undefined) =>
  plan?.benefits.find((benefit) => benefit.id === benefitId);
