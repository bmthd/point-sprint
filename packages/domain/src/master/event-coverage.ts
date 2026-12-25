import type { OfficialEvent } from "#/model/official-event.ts";

function addDays(date: string, days: number): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Whether no official event is still running `leadDays` days after `today` (both `YYYY-MM-DD`).
 * The top page lists only events that have not ended, so the next event has to be in the master
 * before then.
 */
export function eventMasterRunsOut(
  events: OfficialEvent[],
  today: string,
  leadDays: number,
): boolean {
  const horizon = addDays(today, leadDays);
  return events.every((event) => event.period.end < horizon);
}

/**
 * An event Rakuten holds on about the same days every year, which the collection is meant to pick
 * up from its page by `due` (`MM-DD`), its `id` starting with `idPrefix`. An event held several
 * times a year, like 楽天スーパーSALE, has one for each.
 */
export type YearlyEvent = { name: string; idPrefix: string; due: string; until: string };

/**
 * The yearly events that the master lacks this year, from their `due` to their `until` (`MM-DD`),
 * as no event of theirs overlaps those days: the collection did not pick them up, and the operator
 * has to add them. An `until` before the `due` runs into the next year, as 新春ポイントアップ祭's
 * 12-27 to 01-03: the window holding `today` is the one that started in December, whether `today`
 * is in its December or its January.
 */
export function missingYearlyEvents(
  events: OfficialEvent[],
  yearly: readonly YearlyEvent[],
  today: string,
): YearlyEvent[] {
  const year = Number(today.slice(0, 4));
  const monthDay = today.slice(5);
  return yearly.filter(({ idPrefix, due, until }) => {
    const wraps = until < due;
    if (wraps ? monthDay < due && monthDay > until : monthDay < due || monthDay > until) {
      return false;
    }
    const fromYear = wraps && monthDay <= until ? year - 1 : year;
    const [from, to] = [`${fromYear}-${due}`, `${wraps ? fromYear + 1 : fromYear}-${until}`];
    return !events.some(
      (event) =>
        event.id.startsWith(idPrefix) && event.period.start <= to && from <= event.period.end,
    );
  });
}
