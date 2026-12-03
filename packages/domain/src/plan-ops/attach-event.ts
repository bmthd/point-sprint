import { campaignTemplates } from "#/master/campaigns.ts";
import { eventPlanName } from "#/master/create-plan.ts";
import { instantiateCampaign } from "#/master/instantiate.ts";
import { isRakumaBenefit, rakumaFor } from "#/master/rakuma.ts";
import { comesWithPlan } from "#/model/campaign-template.ts";
import type { Id, IsoDate, Period } from "#/model/common.ts";
import type { OfficialEvent } from "#/model/official-event.ts";
import type { Plan } from "#/model/plan.ts";
import { eventPlanPeriod } from "./presale.ts";

/**
 * Returns the plan attached to an official event, as `createPlan` would have made it from the
 * event: the event's id, period and benefits. The fixed campaigns (days ending in 5 or 0) and the
 * ラクマ購入 +1倍 stay with their ids and whether the user turned them on; one the plan lacks is
 * added disabled with an id from `newId`. The ラクマ購入 +1倍 takes the new event's days and key.
 * The other benefits are replaced. The orders stay, and those outside the new period move to
 * `movedOrderDate` of `today`. The name becomes the event's while it is the one the plan was made
 * with (`attachedPlanName`). The given plan and event are not changed.
 */
export function attachToEvent(
  plan: Plan,
  event: OfficialEvent,
  newId: () => Id,
  today: IsoDate,
  previous?: OfficialEvent,
): Plan {
  const fixedCampaigns = campaignTemplates.filter(comesWithPlan).map((template) => {
    const kept = plan.benefits.find((benefit) => benefit.sharedKey === template.benefit.sharedKey);
    return kept ? structuredClone(kept) : instantiateCampaign(template, { id: newId() });
  });
  const rakuma = rakumaFor(event, plan.benefits.find(isRakumaBenefit), newId);
  const period = eventPlanPeriod(event);
  const date = movedOrderDate(period, today);
  return {
    ...structuredClone(plan),
    name: attachedPlanName(plan, event, previous),
    officialEventId: event.id,
    period,
    benefits: [...structuredClone(event.benefits), rakuma, ...fixedCampaigns],
    orders: plan.orders.map((order) =>
      order.date < period.start || order.date > period.end
        ? { ...structuredClone(order), date }
        : structuredClone(order),
    ),
  };
}

/**
 * Returns the plan carried over to another event: attached to it as `attachToEvent` does, and
 * released from hold, since it is carried over to count in the new event. The given plan and event
 * are not changed.
 */
export function carryOverToEvent(
  plan: Plan,
  event: OfficialEvent,
  newId: () => Id,
  today: IsoDate,
  previous: OfficialEvent | undefined,
): Plan {
  const carried = attachToEvent(plan, event, newId, today, previous);
  delete carried.onHold;
  return carried;
}

/**
 * The name the plan takes on attaching to `event`: the event's while the plan still has the name it
 * was made with, that of `previous` (its event before) or of a plan made without an event. A name
 * the user gave it stays, and so does one made from an event that is no longer known.
 */
export function attachedPlanName(
  plan: Pick<Plan, "name">,
  event: OfficialEvent,
  previous: OfficialEvent | undefined,
): string {
  const made = previous ? plan.name === eventPlanName(previous) : OWN_PLAN_NAME.test(plan.name);
  return made ? eventPlanName(event) : plan.name;
}

/** The names `ownPlanName` gives. */
const OWN_PLAN_NAME = /^\d{1,2}月の買い物$/;

/**
 * The day that the orders outside the period move to on attaching or carrying over a plan: today
 * during the period, its first day before it, and its last day after it.
 */
export function movedOrderDate(period: Period, today: IsoDate): IsoDate {
  if (today < period.start) return period.start;
  if (today > period.end) return period.end;
  return today;
}
