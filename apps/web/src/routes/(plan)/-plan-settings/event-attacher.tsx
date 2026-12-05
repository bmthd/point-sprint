import { useSpuLossNotice } from "#/routes/(plan)/-spu-loss-notice.tsx";
import { settingsPanel } from "#/routes/(plan)/-plan-search.ts";
import { useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import {
  attachedPlanName,
  type Benefit,
  eventPlanPeriod,
  movedOrderDate,
  type OfficialEvent,
  type Plan,
} from "@workspaces/domain";
import {
  Button,
  Card,
  Field,
  Flex,
  List,
  Modal,
  NativeSelect,
  Text,
  useBoolean,
  mergeRefs,
} from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { planAtom } from "#/state/derived.ts";
import { attachToEventAtom, carryOverToEventAtom } from "#/state/plan-operations.ts";
import { officialEventsAtom } from "#/routes/-official-events.ts";
import { ExpandChevronIcon } from "#/routes/(plan)/-expand-chevron-icon.tsx";
import { useToday } from "#/routes/-use-today.ts";
import { monthDay, tokyoToday } from "#/ui/dates.ts";
import { isAddedCampaign } from "./campaign-toggles.tsx";
import { PlanNameField } from "./plan-name-field.tsx";
import { useSaveSettingsChange, whenText } from "./settings-shared.ts";

const periodText = (event: OfficialEvent) => whenText({ type: "range", ...eventPlanPeriod(event) });

const now = () => new Date();

/** Whether `benefit` came with the plan's event, so that its card is where the event is changed. */
export function isEventBenefit(plan: Pick<Plan, "officialEventId">, benefit: Benefit) {
  return plan.officialEventId !== undefined && !isAddedCampaign(plan, benefit);
}

/** Opens and scrolls to the event card requested by the URL. */
export function useEventChangeRequest(planId: string, enabled: boolean, open: () => void) {
  const { focus } = useSearch({ strict: false });
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const closesBack = useLocation({ select: (location) => location.state.closesBack });
  const requested = enabled && focus === "event";
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element || !requested) return;
      open();
      requestAnimationFrame(() => element.scrollIntoView({ block: "start" }));
      if (pathname === "/plan/settings") {
        void navigate({
          to: "/plan/settings",
          search: { id: planId },
          replace: true,
          resetScroll: false,
          state: { closesBack },
        });
      } else {
        void navigate({
          ...settingsPanel(planId),
          replace: true,
          resetScroll: false,
          state: { closesBack },
        });
      }
    },
    [requested, open, navigate, pathname, planId, closesBack],
  );
}

/**
 * The fields at the top of the opened card of the plan's event: the plan's name, and the event it
 * is carried over to.
 */
export function EventPlanFields({ planId }: { planId: string }) {
  return (
    <>
      <PlanNameField planId={planId} />
      <EventCarryOver planId={planId} />
    </>
  );
}

/**
 * 「公式イベント」 for a plan with no card of its event's benefits, which is mostly a plan made
 * without an event: a summary that opens to the plan's name and its event. A plan without an event
 * is attached to one of the master's events here, after saying what the event's period and
 * benefits replace; a plan of an event is carried over as in its event's card.
 */
export function PlanEventCard({ planId }: { planId: string }) {
  const plan = useAtomValue(planAtom(planId));
  const events = useAtomValue(officialEventsAtom);
  const attach = useSetAtom(attachToEventAtom);
  const save = useSaveSettingsChange(planId);
  const checkSpuLoss = useSpuLossNotice(planId);
  const today = useToday(now);
  const [open, { on, toggle }] = useBoolean();
  const sectionRef = useRef<HTMLElement>(null);
  const panelId = useId();
  const eventRequest = useEventChangeRequest(planId, plan?.officialEventId !== undefined, on);
  const cardRef = useMemo(() => mergeRefs(sectionRef, eventRequest), [sectionRef, eventRequest]);
  if (!plan) return null;
  const attached = plan.officialEventId !== undefined;
  const title = attached
    ? (events.find((event) => event.id === plan.officialEventId)?.name ?? "公式イベント")
    : "イベントなし";
  return (
    <Card.Root as="section" ref={cardRef} tabIndex={-1} aria-label="公式イベント" overflow="hidden">
      {/* The summary takes two lines, so the row grows with it instead of the button's fixed height. */}
      <Button
        variant="ghost"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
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
            {title}
          </Text>
          <Text as="span" fontSize="xs" color="fg.muted" fontVariantNumeric="tabular-nums">
            {whenText({ type: "range", ...plan.period })}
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
          {attached ? (
            <EventPlanFields planId={planId} />
          ) : (
            <>
              <PlanNameField planId={planId} />
              {events.length > 0 ? (
                <EventPicker
                  plan={plan}
                  events={events}
                  label="イベント"
                  note="イベントの前に作ったプランを、あとから公開されたイベントに結びつけます。期間と特典がイベントのものになります。"
                  action="結びつける"
                  title="公式イベントに結びつけますか？"
                  today={today}
                  onChoose={(event, today) =>
                    save(checkSpuLoss(() => attach({ planId: plan.id, event, today })))
                  }
                />
              ) : null}
            </>
          )}
        </Flex>
      ) : null}
    </Card.Root>
  );
}

/**
 * 「イベント」 at the top of the opened card of the plan's event: carries the plan over to any other
 * event, before or after its own, which also releases its hold. Says so when there is none yet.
 */
export function EventCarryOver({ planId }: { planId: string }) {
  const plan = useAtomValue(planAtom(planId));
  const events = useAtomValue(officialEventsAtom);
  const carryOver = useSetAtom(carryOverToEventAtom);
  const save = useSaveSettingsChange(planId);
  const checkSpuLoss = useSpuLossNotice(planId);
  const today = useToday(now);
  if (!plan || events.length === 0) return null;
  const previous = events.find((candidate) => candidate.id === plan.officialEventId);
  const candidates = events.filter((candidate) => candidate.id !== plan.officialEventId);
  if (candidates.length === 0) {
    return (
      <Field.Root label="イベント">
        <Text fontSize="sm" color="fg.muted">
          ほかのイベントはまだありません。次のイベントが公開されたら、ここで選べます。
        </Text>
      </Field.Root>
    );
  }
  return (
    <EventPicker
      plan={plan}
      events={candidates}
      label="イベント"
      placeholder="別のイベントを選ぶ"
      note="注文を残したまま、プランを別のイベントに引き継ぎます。期間と特典がイベントのものになります。"
      action="引き継ぐ"
      title="別のイベントに引き継ぎますか？"
      releasesHold={plan.onHold === true}
      previous={previous}
      today={today}
      onChoose={(event, today) =>
        save(checkSpuLoss(() => carryOver({ planId: plan.id, event, previous, today })))
      }
    />
  );
}

/**
 * Picks one of `events`, and `onChoose` it after saying what the event's period and benefits
 * replace and which day the orders outside its period move to. `today` is unset until hydrated,
 * where the day is taken when it is chosen.
 */
function EventPicker({
  plan,
  events,
  label,
  placeholder = "イベントを選ぶ",
  note,
  action,
  title,
  releasesHold = false,
  previous,
  today,
  onChoose,
}: {
  plan: Plan;
  events: OfficialEvent[];
  label: string;
  placeholder?: string;
  note: string;
  action: string;
  title: string;
  releasesHold?: boolean;
  /** The plan's event before, whose name the plan may have; none on a plan without an event. */
  previous?: OfficialEvent;
  today: string | undefined;
  onChoose: (event: OfficialEvent, today: string) => void;
}) {
  // The event chosen last, kept while the confirmation closes so its words stay. The select shows
  // it only while the confirmation is open: a cancelled choice is gone, a confirmed one is the
  // plan's event and leaves the choices.
  const [eventId, setEventId] = useState("");
  const [asking, setAsking] = useState(false);
  const event = events.find((candidate) => candidate.id === eventId);
  const period = event ? eventPlanPeriod(event) : undefined;
  const name = event ? attachedPlanName(plan, event, previous) : plan.name;
  const movedTo = period && movedOrderDate(period, today ?? tokyoToday(now()));
  const outside = period
    ? plan.orders.filter((order) => order.date < period.start || order.date > period.end).length
    : 0;
  return (
    <>
      <Field.Root label={label}>
        {/* Not `placeholder`, which would name the select in place of its label. */}
        <NativeSelect.Root
          value={asking ? eventId : ""}
          onChange={(change) => {
            setEventId(change.currentTarget.value);
            setAsking(change.currentTarget.value !== "");
          }}
        >
          <option value="">{placeholder}</option>
          {events.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.name}（{periodText(candidate)}）
            </option>
          ))}
        </NativeSelect.Root>
      </Field.Root>
      <Text fontSize="xs" color="fg.muted">
        {note}
      </Text>
      <Modal.Root
        title={title}
        body={
          <List.Root styleType="disc" gap="1">
            <List.Item>
              期間を「{event?.name}」の {event ? periodText(event) : ""} にします。
            </List.Item>
            {name !== plan.name ? <List.Item>名前を「{name}」にします。</List.Item> : null}
            <List.Item>
              特典をイベントのものに置き換えます。手で直した期間と上限、追加したキャンペーンは消えます。
            </List.Item>
            <List.Item>5と0のつく日などは、エントリーの状態ごと残ります。</List.Item>
            {outside > 0 ? (
              <List.Item>
                期間の外になる注文が {outside} 件あります。{movedTo ? monthDay(movedTo) : ""}{" "}
                の注文に移します。
              </List.Item>
            ) : null}
            {releasesHold ? (
              <List.Item>プランの保留を解き、ほかのプランと合わせて計算します。</List.Item>
            ) : null}
          </List.Root>
        }
        cancel="キャンセル"
        success={{ children: action, colorScheme: "primary" }}
        open={asking}
        onClose={() => setAsking(false)}
        onSuccess={() => {
          if (event) onChoose(event, today ?? tokyoToday(now()));
          setAsking(false);
        }}
      />
    </>
  );
}
