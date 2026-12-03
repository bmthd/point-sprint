import { ClientOnly, useHydrated, useNavigate } from "@tanstack/react-router";
import {
  type OfficialEvent,
  type Plan,
  createPlan,
  eventPlanName,
  newId,
  ownPlanName,
} from "@workspaces/domain";
import { Box, Button, Flex, Modal, Text } from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";
import { useRef, useState, useTransition } from "react";
import { replacePlan, runSavePlanAtom } from "#/state/mutations.ts";
import { plansAtom, plansQueryAtom } from "#/state/query-atoms.ts";
import { ShareSection } from "#/routes/-sidebar/share-section.tsx";
import { tokyoToday } from "#/ui/dates.ts";
import { officialEventsQueryAtom } from "#/routes/-official-events.ts";
import { useToday } from "#/routes/-use-today.ts";
import { EventSection } from "./event-section.tsx";
import { Hero, SampleCard } from "./hero.tsx";
import { PlanSection } from "./plan-section.tsx";
import { type StartTarget, startLabel, startTarget } from "./start-target.ts";

/** How long the events the hero's button leads to stay outlined. */
const HIGHLIGHT_MS = 2400;

/** That all of `element` is on the screen. */
function inView(element: HTMLElement): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return top >= 0 && bottom <= window.innerHeight;
}

/** The button a plan was started from: the hero's, or one in the events. */
type Origin = "hero" | "events";

/**
 * What `now` is overridden by in tests; the default is the real clock. `renderedToday` is the day in
 * Japan the Worker rendered the page for, which the page keeps until it runs.
 */
export function TopPage({
  now = () => new Date(),
  renderedToday,
}: {
  now?: () => Date;
  renderedToday?: string;
}) {
  const navigate = useNavigate();
  const today = useToday(now);
  // The events' statuses start from the day the page was rendered for, so that they do not
  // move as it hydrates, then follow the browser's today, should a page kept from the day before
  // reach it.
  const hydrated = useHydrated();
  const shownToday = hydrated ? today : renderedToday;
  const savePlan = useSetAtom(runSavePlanAtom);
  // The plan being made: the page stays and its button loads until the plan is saved and open.
  const [creating, startCreating] = useTransition();
  const [started, setStarted] = useState<{ event?: OfficialEvent; origin: Origin }>();
  // Where the plan that could not be saved was started, so the error shows next to that button.
  const [failed, setFailed] = useState<Origin>();
  const plans = useAtomValue(plansAtom);
  // A plan is started only once the saved ones have been read: before that the list is empty, and
  // a plan whose name is taken would be made again without asking.
  const { isSuccess: plansLoaded } = useAtomValue(plansQueryAtom);
  const disabled = !hydrated || !plansLoaded || creating;
  const startedFrom = (origin: Origin) =>
    creating && started?.origin === origin ? started : undefined;
  const [duplicate, setDuplicate] = useState<{
    existing: Plan;
    event?: OfficialEvent;
    origin: Origin;
  }>();
  const { data: events, isError } = useAtomValue(officialEventsQueryAtom);
  // Events kept from before a read that failed are not offered: the list says they cannot be read.
  const liveTarget = startTarget(isError ? undefined : events, shownToday, plans);
  // Where the button went when it was pressed, kept while the plan it started is saved: the plan
  // is in the list before it is saved, and the button would say 「続きを計算する」 meanwhile.
  const [pressedTarget, setPressedTarget] = useState<StartTarget>();
  const target = creating && pressedTarget ? pressedTarget : liveTarget;
  // The events the hero's button asked to choose between, outlined in the list for a moment.
  const [highlighted, setHighlighted] = useState<string[]>();
  const highlightTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const start = () => {
    setPressedTarget(target);
    if (target.kind === "create") return create(target.event, "hero");
    if (target.kind === "resume") {
      return void navigate({ to: "/plan", search: { id: target.plan.id } });
    }
    const section = document.getElementById("events");
    // A wide screen has the events in its first screen: they are outlined where they are.
    if (section && !inView(section)) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      section.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    }
    section?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    if (target.events.length > 0) {
      clearTimeout(highlightTimer.current);
      setHighlighted(target.events.map((event) => event.id));
      highlightTimer.current = setTimeout(() => setHighlighted(undefined), HIGHLIGHT_MS);
    }
  };

  const nameOf = (event: OfficialEvent | undefined, date: Date) =>
    event ? eventPlanName(event) : ownPlanName(tokyoToday(date));

  const request = (event: OfficialEvent | undefined, origin: Origin) => {
    const name = nameOf(event, now());
    const existing = plans.find((plan) => plan.name === name);
    if (existing) setDuplicate({ existing, event, origin });
    else create(event, origin);
  };

  const create = (event: OfficialEvent | undefined, origin: Origin) => {
    setStarted({ event, origin });
    setFailed(undefined);
    startCreating(async () => {
      const date = now();
      const id = newId();
      const name = nameOf(event, date);
      try {
        await savePlan(
          replacePlan(
            createPlan({
              id,
              name,
              event,
              now: date.toISOString(),
              newId,
            }),
          ),
        );
        await navigate({ to: "/plan", search: { id } });
      } catch {
        setFailed(origin);
      }
    });
  };

  return (
    <Box as="main">
      {/* The first screen: the hero and the events fill the screen under the header, so the footer
          starts just below it. The height is the small viewport's (svh), which stays the same while
          the browser's toolbar slides in and out on a scroll; with dvh it changed on every scroll
          and moved everything under it. */}
      <Flex direction="column" minH="calc(100svh - {sizes.14} - 1px)">
        <Hero
          onStart={start}
          label={startLabel(target)}
          toEvents={target.kind === "choose" && target.events.length > 0}
          disabled={disabled}
          loading={startedFrom("hero") !== undefined}
          failed={failed === "hero"}
          aside={
            <ClientOnly fallback={<SampleCard />}>
              {plans.length === 0 ? <SampleCard /> : <PlanSection />}
            </ClientOnly>
          }
        />
        <EventSection
          today={shownToday}
          highlighted={highlighted}
          disabled={disabled}
          starting={startedFrom("events")}
          onCreate={(event) => request(event, "events")}
          onCreateWithoutEvent={() => request(undefined, "events")}
          failed={failed === "events"}
        />
      </Flex>
      <Box maxW="1280px" mx="auto" px={{ base: "6", md: "5" }} pb="10">
        <Box maxW="sm" mx="auto">
          <ShareSection />
        </Box>
      </Box>
      <Modal.Root open={duplicate !== undefined} onClose={() => setDuplicate(undefined)}>
        <Modal.Content>
          <Modal.Header>
            <Modal.Title>同じ名前のプランがあります</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            <Text>「{duplicate?.existing.name}」はすでにあります。</Text>
          </Modal.Body>
          {/* Side by side when they fit; stacked otherwise, with the main one on top. */}
          <Modal.Footer flexWrap="wrap-reverse">
            <Button
              variant="outline"
              size="lg"
              flexGrow="1"
              onClick={() => {
                if (!duplicate) return;
                setDuplicate(undefined);
                create(duplicate.event, duplicate.origin);
              }}
            >
              新しく作る
            </Button>
            <Button
              colorScheme="primary"
              size="lg"
              flexGrow="1"
              onClick={() => {
                if (duplicate)
                  void navigate({ to: "/plan", search: { id: duplicate.existing.id } });
              }}
            >
              既存のプランを開く
            </Button>
          </Modal.Footer>
        </Modal.Content>
      </Modal.Root>
    </Box>
  );
}
