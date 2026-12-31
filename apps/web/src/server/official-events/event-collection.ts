import {
  type Benefit,
  MOBILE_SPU_ID,
  type OfficialEvent,
  OfficialEventSchema,
  presaleOf,
  tokyoDateTime,
} from "@workspaces/domain";
import * as v from "valibot";
import {
  BLACK_FRIDAY_URL,
  MARATHON_URL,
  NEWYEAR_POINTUP_URL,
  SCHEDULE_URL,
  SUPERSALE_URL,
  THANKS_URL,
  type CurrentRound,
  type PresaleWindow,
  type ScheduledRound,
  type SpendTiersRound,
} from "./event-pages.ts";

// Turns what was read from the marathon pages, the other shop-around campaigns' pages and the
// 新春ポイントアップ祭 page
// (event-pages.ts) into rows of the event master (event-store.ts). A row is published only
// when it passes the checks below; otherwise the row already published stays as it is, and the
// reason goes into the run's message, where the operator finds it (docs/event-master.md).

/**
 * `published` rows are served; `pending` ones failed a check and wait for the operator; `rejected`
 * ones were turned down by the operator.
 */
export type EventStatus = "published" | "pending" | "rejected";

export type StoredEvent = {
  event: OfficialEvent;
  status: EventStatus;
  /** Fixed by the operator: collection leaves it alone. */
  locked: boolean;
};

export type EventWrite = {
  event: OfficialEvent;
  status: "published" | "pending";
  sourceUrl: string;
};

export type RunOutcome = "ok" | "warning" | "failed";

export type Collection = { writes: EventWrite[]; outcome: RunOutcome; notes: string[] };

/** What was read from a page, or why the page could not be fetched. */
export type PageReading<T> = { read: T } | { error: string };

/**
 * 「最大10倍」 on the guide (docs/event-master.md), used until a round's own page shows its rate:
 * 「最大は10ショップ購入時のポイント10倍です」.
 */
const GUIDE_MAX_RATE = 10;

const daysBetween = (start: string, end: string) =>
  (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;

/** What makes `event` unlikely to be what Rakuten announced, or `[]` when nothing does. */
export function checkEvent(event: OfficialEvent): string[] {
  const parsed = v.safeParse(OfficialEventSchema, event);
  if (!parsed.success) {
    return parsed.issues.map(
      (issue) => `形が正しくない（${v.getDotPath(issue) ?? "全体"}: ${issue.message}）`,
    );
  }
  const problems: string[] = [];
  const days = daysBetween(event.period.start, event.period.end);
  if (!(days >= 2 && days <= 14)) problems.push(`期間が ${days} 日`);
  for (const benefit of event.benefits) {
    if (benefit.kind === "spend-tiers") {
      // The pages count the usual 1倍 in; the tiers leave it out.
      const maxRate = Math.max(...benefit.params.tiers.map((tier) => tier.rate)) + 1;
      if (!(maxRate >= 1 && maxRate <= 20)) problems.push(`倍率が最大 ${maxRate} 倍`);
      const { cap } = benefit.params;
      if (cap !== undefined && !(cap >= 1000 && cap <= 100_000)) problems.push(`上限が ${cap}`);
      const ascending = benefit.params.tiers.every(
        (tier, index, tiers) =>
          index === 0 ||
          (tier.minAmount > (tiers[index - 1]?.minAmount ?? 0) &&
            tier.rate > (tiers[index - 1]?.rate ?? 0)),
      );
      if (!ascending) problems.push("段階が金額・倍率の順になっていない");
      continue;
    }
    if (benefit.kind !== "shop-around") continue;
    // The pages count the usual 1倍 in; the tiers leave it out.
    const maxRate = Math.max(...benefit.params.tiers.map((tier) => tier.rate)) + 1;
    if (!(maxRate >= 1 && maxRate <= 20)) problems.push(`倍率が最大 ${maxRate} 倍`);
    const { cap } = benefit.params;
    if (cap !== undefined && !(cap >= 1000 && cap <= 100_000)) problems.push(`上限が ${cap}`);
    const { presale } = benefit.conditions;
    if (presale) {
      // 2026-12: 12-03 20:00〜12-04 19:59, the day before the period, which starts at 20:00.
      const start = tokyoDateTime(presale.start).date;
      const end = tokyoDateTime(presale.end).date;
      const before = daysBetween(start, event.period.start);
      if (!(
        presale.start < presale.end &&
        end <= event.period.start &&
        before >= 2 &&
        before <= 4
      )) {
        problems.push(`先行セールが ${presale.start}〜${presale.end}`);
      }
    }
  }
  return problems;
}

/**
 * A shop-around campaign as an event: 2〜10 shops pay 2〜10倍 when `maxRate` is 10, and the
 * shop-around keeps `benefitId` across updates.
 */
function shopAroundEvent(input: {
  id: string;
  name: string;
  period: OfficialEvent["period"];
  times?: OfficialEvent["times"];
  maxRate: number;
  cap: number | undefined;
  benefitId: string;
  /** For 楽天モバイル's users (楽天スーパーSALE). */
  presale?: PresaleWindow;
}): OfficialEvent {
  const { id, name, period, times, maxRate, cap, benefitId, presale } = input;
  const shopAround: Benefit = {
    id: benefitId,
    kind: "shop-around",
    category: "campaign",
    label: "ショップ買いまわり",
    enabled: true,
    amountBasis: "tax-excluded",
    capScope: "campaign",
    sharedKey: id,
    conditions: {
      dateRule: { type: "range", ...period },
      ...(presale ? { presale: { ...presale, spuBenefitId: MOBILE_SPU_ID } } : {}),
    },
    params: {
      // 「購入ショップ数に応じ、ポイント倍率が2倍、3倍と最大10倍まで増加」, less the usual 1倍.
      tiers: Array.from({ length: maxRate - 1 }, (_, index) => ({
        minShops: index + 2,
        rate: index + 1,
      })),
      ...(cap === undefined ? {} : { cap }),
      roundingUnit: "item",
    },
  };
  return {
    id,
    name,
    period: { ...period },
    ...(times ? { times: { ...times } } : {}),
    benefits: [shopAround],
  };
}

/** The marathon round as an event, named 「お買い物マラソン」 and its title. */
export function marathonEvent(input: {
  round: ScheduledRound;
  maxRate: number;
  cap: number | undefined;
  benefitId: string;
}): OfficialEvent {
  const { round, ...rest } = input;
  return shopAroundEvent({
    id: `marathon-${round.period.start}`,
    name: `お買い物マラソン${round.title}`,
    period: round.period,
    ...(round.times ? { times: round.times } : {}),
    ...rest,
  });
}

/** JSON with the keys of each object sorted, so two events built differently compare equal. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => a.localeCompare(b)))
      : inner,
  );

const shopAroundOf = (event: OfficialEvent | undefined) => {
  const benefit = event?.benefits.find((candidate) => candidate.kind === "shop-around");
  return benefit?.kind === "shop-around" ? benefit : undefined;
};

const samePeriod = (a: ScheduledRound["period"], b: ScheduledRound["period"]) =>
  a.start === b.start && a.end === b.end;

const overlaps = (a: ScheduledRound["period"], b: ScheduledRound["period"]) =>
  a.start <= b.end && b.start <= a.end;

const MARATHON_NAME = "お買い物マラソン";

/** The run's message so far: a warning is a note that also turns the outcome to `warning`. */
type RunLog = { notes: string[]; outcome: RunOutcome };

function warn(log: RunLog, note: string) {
  log.notes.push(note);
  log.outcome = "warning";
}

/**
 * The round the marathon page shows, if it can be trusted, and `ahead` when the schedule page does
 * not list that round yet.
 */
function readMarathonPage(
  marathon: PageReading<CurrentRound | undefined>,
  rounds: readonly ScheduledRound[],
  log: RunLog,
): { current?: CurrentRound; ahead?: ScheduledRound } {
  if ("error" in marathon) {
    warn(log, `マラソンのページを取得できない（${marathon.error}）`);
    return {};
  }
  const current = marathon.read;
  // Between rounds, the page says only 「終了しました」.
  if (!current) {
    log.notes.push("マラソンのページに開催中・開催直前の回がない");
    return {};
  }
  if (!current.campaignName.startsWith(MARATHON_NAME)) {
    warn(log, `マラソンのページのキャンペーン名が「${current.campaignName}」`);
    return {};
  }
  if (rounds.some((round) => samePeriod(round.period, current.period))) return { current };
  // The schedule page shows a month's rounds, and the marathon page may show the next month's
  // first round before the schedule page moves on (2026-11-02). A round that overlaps one on the
  // schedule page is more likely read wrong.
  if (rounds.some((round) => overlaps(round.period, current.period))) {
    warn(
      log,
      `マラソンのページの期間 ${current.period.start}〜${current.period.end} がスケジュールのページにない`,
    );
    return {};
  }
  const ahead: ScheduledRound = {
    // marathonEvent names the round 「お買い物マラソン」 and its title, so this gives the
    // campaign's name, such as 「お買い物マラソン&ジャンル祭」.
    title: current.campaignName.slice(MARATHON_NAME.length),
    period: current.period,
    ...(current.times ? { times: current.times } : {}),
  };
  return { current, ahead };
}

/** Whether the operator fixed or turned down the stored row, which collection then leaves alone. */
function heldByOperator(id: string, existing: StoredEvent | undefined, log: RunLog): boolean {
  if (!existing?.locked && existing?.status !== "rejected") return false;
  log.notes.push(`${id}: ${existing.locked ? "固定" : "却下"}されているので更新しない`);
  return true;
}

/**
 * The row to write for `event`, or `undefined` when the stored row should stay: the stored row is
 * the same, or `event` fails the checks and a row is already stored. `noted` words the note for
 * 「追加」 or 「更新」.
 */
function checkedWrite(
  input: {
    event: OfficialEvent;
    existing: StoredEvent | undefined;
    sourceUrl: string;
    noted: (change: string) => string;
  },
  log: RunLog,
): EventWrite | undefined {
  const { event, existing, sourceUrl, noted } = input;
  const problems = checkEvent(event);
  if (problems.length > 0) {
    warn(log, `${event.id}: ${problems.join("、")}`);
    // The row already published stays; a new one waits for the operator.
    return existing ? undefined : { event, status: "pending", sourceUrl };
  }
  if (existing?.status === "published" && canonical(existing.event) === canonical(event)) {
    return undefined;
  }
  log.notes.push(noted(existing ? "更新" : "追加"));
  return { event, status: "published", sourceUrl };
}

/** The row to write for one round, or `undefined` when the stored row should stay. */
function writeRound(
  input: {
    round: ScheduledRound;
    /** The marathon page's reading of this round, when it shows it. */
    shown: CurrentRound | undefined;
    existing: StoredEvent | undefined;
    /** Only on the marathon page, not yet on the schedule page. */
    ahead: boolean;
    newId: () => string;
  },
  log: RunLog,
): EventWrite | undefined {
  const { round, shown, existing, ahead, newId } = input;
  const id = `marathon-${round.period.start}`;
  if (heldByOperator(id, existing, log)) return undefined;
  // The marathon page leaves at the round's end; the cap read while it showed the round stays.
  const keepsCap =
    existing &&
    shopAroundOf(existing.event)?.params.cap !== undefined &&
    samePeriod(existing.event.period, round.period);
  if (!shown && keepsCap) return undefined;
  const event = marathonEvent({
    round,
    maxRate: shown?.maxRate ?? GUIDE_MAX_RATE,
    cap: shown?.cap,
    benefitId: shopAroundOf(existing?.event)?.id ?? newId(),
  });
  return checkedWrite(
    {
      event,
      existing,
      sourceUrl: shown ? MARATHON_URL : SCHEDULE_URL,
      noted: (change) =>
        ahead
          ? `${id}: スケジュールのページにまだない回を、マラソンのページから${change}`
          : `${id}: ${change}`,
    },
    log,
  );
}

/**
 * The rows to write for the rounds that have not ended by `today` (`YYYY-MM-DD` in Japan). A round
 * the marathon page does not show yet goes in with its period and the guide's rate, and no cap. A
 * round the marathon page shows before the schedule page lists it goes in under the campaign's name
 * until the schedule page gives it one.
 */
export function collectMarathon(input: {
  /** The rounds read from the schedule page. */
  schedule: readonly ScheduledRound[];
  /** The round read from the marathon page, `undefined` when it shows none. */
  marathon: PageReading<CurrentRound | undefined>;
  today: string;
  stored: ReadonlyMap<string, StoredEvent>;
  newId: () => string;
}): Collection {
  const { schedule: rounds, marathon, today, stored, newId } = input;
  if (rounds.length === 0) {
    return { writes: [], outcome: "failed", notes: ["スケジュールのページから回を読めない"] };
  }
  const log: RunLog = { notes: [], outcome: "ok" };
  const { current, ahead } = readMarathonPage(marathon, rounds, log);
  const writes: EventWrite[] = [];
  for (const round of ahead ? [...rounds, ahead] : rounds) {
    if (round.period.end < today) continue;
    const write = writeRound(
      {
        round,
        shown: current && samePeriod(current.period, round.period) ? current : undefined,
        existing: stored.get(`marathon-${round.period.start}`),
        ahead: round === ahead,
        newId,
      },
      log,
    );
    if (write) writes.push(write);
  }
  return { writes, ...log };
}

/**
 * A page that shows one campaign's shop-around, like the marathon's, in the same campaign details,
 * from its entry until its end. It has no schedule page, and the rest of the year it shows no round
 * or cannot be fetched, which is no warning.
 */
type CampaignPage = {
  /** The page's name in the notes, as 「ブラックフライデーのページ」. */
  label: string;
  url: string;
  /** The rows' `id`, before the first day. */
  idPrefix: string;
  /** What the campaign's name holds, as 「ブラックフライデー」. */
  nameIncludes: string;
  /**
   * The row's name, when it is not the campaign's name: 大感謝祭's page names the campaign just
   * 「大感謝祭」, and the row is 「楽天大感謝祭」, as the operator wrote it by hand for 2026.
   */
  name?: string;
  /** Details the page shows next to the campaign's, which are not read. */
  others?: (campaignName: string) => boolean;
};

const BLACK_FRIDAY_PAGE: CampaignPage = {
  label: "ブラックフライデーのページ",
  url: BLACK_FRIDAY_URL,
  idPrefix: "black-friday",
  nameIncludes: "ブラックフライデー",
};

const SUPERSALE_PAGE: CampaignPage = {
  label: "スーパーSALE のページ",
  url: SUPERSALE_URL,
  idPrefix: "supersale",
  nameIncludes: "スーパーSALE",
  // 「楽天スーパーSALE【楽天モバイルご利用者限定！先行セール】」 starts a day earlier, for 楽天モバイル's
  // users only.
  others: (campaignName) => campaignName.includes("楽天モバイル"),
};

const THANKS_PAGE: CampaignPage = {
  label: "大感謝祭のページ",
  url: THANKS_URL,
  idPrefix: "thanks",
  nameIncludes: "大感謝祭",
  name: "楽天大感謝祭",
};

/**
 * The row to write for the round `page` shows, under the campaign's name (「楽天市場のブラックフライデー」,
 * 「楽天スーパーSALE」) or the page's fixed name (「楽天大感謝祭」).
 */
function collectCampaignPage(
  page: CampaignPage,
  input: {
    /** The rounds read from the page, in the order it shows them. */
    fetched: PageReading<readonly CurrentRound[]>;
    /** The 先行セール the page shows next to the round. */
    presale?: PresaleWindow;
    today: string;
    stored: ReadonlyMap<string, StoredEvent>;
    newId: () => string;
  },
): Collection {
  const { fetched, today, stored, newId } = input;
  const log: RunLog = { notes: [], outcome: "ok" };
  if ("error" in fetched) {
    log.notes.push(`${page.label}を取得できない（${fetched.error}）`);
    return { writes: [], ...log };
  }
  const rounds = fetched.read.filter((round) => !page.others?.(round.campaignName));
  const [first] = rounds;
  if (!first) {
    log.notes.push(`${page.label}に開催中・開催直前の回がない`);
    return { writes: [], ...log };
  }
  const shown = rounds.find((round) => round.campaignName.includes(page.nameIncludes));
  if (!shown) {
    warn(log, `${page.label}のキャンペーン名が「${first.campaignName}」`);
    return { writes: [], ...log };
  }
  if (shown.period.end < today) return { writes: [], ...log };
  const id = `${page.idPrefix}-${shown.period.start}`;
  const existing = stored.get(id);
  if (heldByOperator(id, existing, log)) return { writes: [], ...log };
  // The page leaves the 先行セール out once it has ended; the one read while it showed stays.
  const kept = existing && presaleOf(existing.event.benefits);
  const presale = input.presale ?? (kept ? { start: kept.start, end: kept.end } : undefined);
  const event = shopAroundEvent({
    id,
    name: page.name ?? shown.campaignName,
    period: shown.period,
    ...(shown.times ? { times: shown.times } : {}),
    maxRate: shown.maxRate,
    cap: shown.cap,
    benefitId: shopAroundOf(existing?.event)?.id ?? newId(),
    ...(presale ? { presale } : {}),
  });
  const write = checkedWrite(
    { event, existing, sourceUrl: page.url, noted: (change) => `${id}: ${change}` },
    log,
  );
  return { writes: write ? [write] : [], ...log };
}

/** The row to write for the Black Friday the page shows (2026: entry from 11-12, 11-19 to 11-25). */
export function collectBlackFriday(input: {
  page: PageReading<readonly CurrentRound[]>;
  today: string;
  stored: ReadonlyMap<string, StoredEvent>;
  newId: () => string;
}): Collection {
  const { page, ...rest } = input;
  return collectCampaignPage(BLACK_FRIDAY_PAGE, { fetched: page, ...rest });
}

/**
 * The row to write for the 楽天スーパーSALE the page shows: March, June, September and December, from
 * the entry about 6 days before (2026-12: entry from 11-28 10:00, 12-04 20:00 to 12-11 01:59).
 */
export function collectSupersale(input: {
  /** The rounds the page shows, and its 先行セール for 楽天モバイル's users. */
  page: PageReading<{ rounds: readonly CurrentRound[]; presale?: PresaleWindow }>;
  today: string;
  stored: ReadonlyMap<string, StoredEvent>;
  newId: () => string;
}): Collection {
  const { page, ...rest } = input;
  const fetched = "error" in page ? page : { read: page.read.rounds };
  const presale = "read" in page ? page.read.presale : undefined;
  return collectCampaignPage(SUPERSALE_PAGE, { fetched, ...(presale ? { presale } : {}), ...rest });
}

/**
 * The row to write for the 大感謝祭 the page shows: every December, from the entry two days before
 * (2026: entry from 12-17 10:00, 12-19 20:00 to 12-24 01:59). The ラクマ特典 next to it has its own
 * cap and is not part of the shop-around row.
 */
export function collectThanks(input: {
  page: PageReading<readonly CurrentRound[]>;
  today: string;
  stored: ReadonlyMap<string, StoredEvent>;
  newId: () => string;
}): Collection {
  const { page, ...rest } = input;
  return collectCampaignPage(THANKS_PAGE, { fetched: page, ...rest });
}

const spendTiersOf = (event: OfficialEvent | undefined) => {
  const benefit = event?.benefits.find((candidate) => candidate.kind === "spend-tiers");
  return benefit?.kind === "spend-tiers" ? benefit : undefined;
};

/**
 * The row to write for the 新春ポイントアップ祭 the page shows: every year from the entry in late
 * December (2027's round: entry from 2026-12-26 10:00) to 01-03, its rate set by the total spent
 * over its days (docs/event-master.md). The page keeps showing the last round for the rest of the
 * year, which is no warning once it has ended, and neither is a page that cannot be fetched.
 */
export function collectNewyearPointup(input: {
  page: PageReading<SpendTiersRound | undefined>;
  today: string;
  stored: ReadonlyMap<string, StoredEvent>;
  newId: () => string;
}): Collection {
  const { page, today, stored, newId } = input;
  const log: RunLog = { notes: [], outcome: "ok" };
  if ("error" in page) {
    log.notes.push(`新春ポイントアップ祭のページを取得できない（${page.error}）`);
    return { writes: [], ...log };
  }
  const shown = page.read;
  if (!shown) {
    log.notes.push("新春ポイントアップ祭のページに開催中・開催直前の回がない");
    return { writes: [], ...log };
  }
  if (shown.period.end < today) return { writes: [], ...log };
  const id = `newyear-pointup-${shown.period.start}`;
  const existing = stored.get(id);
  if (heldByOperator(id, existing, log)) return { writes: [], ...log };
  const benefit: Benefit = {
    id: spendTiersOf(existing?.event)?.id ?? newId(),
    kind: "spend-tiers",
    category: "campaign",
    label: "新春ポイントアップ祭",
    enabled: true,
    amountBasis: "tax-excluded",
    capScope: "campaign",
    sharedKey: id,
    conditions: { dateRule: { type: "range", ...shown.period } },
    params: { tiers: shown.tiers, cap: shown.cap, roundingUnit: "item" },
  };
  const event: OfficialEvent = {
    id,
    name: "新春ポイントアップ祭",
    period: { ...shown.period },
    ...(shown.times ? { times: { ...shown.times } } : {}),
    benefits: [benefit],
  };
  const write = checkedWrite(
    { event, existing, sourceUrl: NEWYEAR_POINTUP_URL, noted: (change) => `${id}: ${change}` },
    log,
  );
  return { writes: write ? [write] : [], ...log };
}
