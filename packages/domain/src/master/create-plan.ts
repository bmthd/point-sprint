import { comesWithPlan } from "#/model/campaign-template.ts";
import type { Id, IsoDate } from "#/model/common.ts";
import type { OfficialEvent } from "#/model/official-event.ts";
import type { Plan } from "#/model/plan.ts";
import { eventPlanPeriod } from "#/plan-ops/presale.ts";
import { campaignTemplates } from "./campaigns.ts";
import { instantiateCampaign } from "./instantiate.ts";
import { rakumaFor } from "./rakuma.ts";

const tokyoDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The name a plan for `event` gets, as 「10月 お買い物マラソン」. */
export function eventPlanName(event: Pick<OfficialEvent, "name" | "period">): string {
  return `${monthOfDate(event.period.start)}月 ${event.name}`;
}

/** The name a plan made without an event on `today` gets, as 「10月の買い物」. */
export function ownPlanName(today: IsoDate): string {
  return `${monthOfDate(today)}月の買い物`;
}

const monthOfDate = (date: IsoDate) => Number(date.slice(5, 7));

export function createPlan(input: {
  id: string;
  name: string;
  event?: OfficialEvent;
  now: string;
  newId: () => Id;
}): Plan {
  const { id, name, event, now, newId } = input;
  // Fixed campaigns (days ending in 5 or 0) are judged by their date rule, so every plan gets them.
  // They stay disabled until the user says they entered.
  const fixedCampaigns = campaignTemplates
    .filter(comesWithPlan)
    .map((template) => instantiateCampaign(template, { id: newId() }));
  const today = tokyoDate.format(new Date(now));
  return {
    id,
    name,
    ...(event ? { officialEventId: event.id } : {}),
    period: event ? eventPlanPeriod(event) : { start: today, end: today },
    // The SPU is not the plan's: it is the account's for each month (`planWithSpu`).
    benefits: event
      ? [...structuredClone(event.benefits), rakumaFor(event, undefined, newId), ...fixedCampaigns]
      : fixedCampaigns,
    orders: [],
    updatedAt: now,
  };
}
