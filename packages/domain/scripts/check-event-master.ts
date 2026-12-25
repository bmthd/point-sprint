// Fails when no official event the site serves is still running a week from today in Japan, when a
// yearly event is not served by its due date, or when the site does not serve them, so the Event
// master workflow opens an issue: the collection from Rakuten's pages has stopped working
// (docs/event-master.md). Run by Node, which strips the types.
import {
  type YearlyEvent,
  eventMasterRunsOut,
  missingYearlyEvents,
} from "#/master/event-coverage.ts";
import type { OfficialEvent } from "#/model/official-event.ts";

const url = process.env.EVENTS_URL ?? "https://point-sprint.bmth.dev/events.json";
const leadDays = 7;
/**
 * Collected from their pages (docs/event-master.md). Black Friday's page has shown the year's
 * campaign from its entry, which opened on 11-18 at the latest in 2020〜2026, and the campaign
 * ended on 11-27 at the latest. 楽天スーパーSALE runs from the 4th 20:00 to the 11th 01:59 of March,
 * June, September and December, and its page shows it from the entry, about 6 days before. 大感謝祭
 * runs from 12-19 20:00, its entry opens two days before (2026: 12-17 10:00), and it ends on
 * 12-24〜12-26 depending on the year (2026: 12-24 01:59), so it is due the day before it starts.
 * 新春ポイントアップ祭 runs 01-01〜01-03 and its entry opens in late December (2027's round:
 * 2026-12-26 10:00), so it is due the day after the entry opens and watched until it ends.
 */
const supersale = (month: string): YearlyEvent => ({
  name: `楽天スーパーSALE（${Number(month)}月）`,
  idPrefix: "supersale-",
  due: `${month}-03`,
  until: `${month}-10`,
});
const yearly: YearlyEvent[] = [
  { name: "ブラックフライデー", idPrefix: "black-friday-", due: "11-19", until: "11-27" },
  { name: "楽天大感謝祭", idPrefix: "thanks-", due: "12-18", until: "12-26" },
  { name: "新春ポイントアップ祭", idPrefix: "newyear-pointup-", due: "12-27", until: "01-03" },
  ...["03", "06", "09", "12"].map(supersale),
];
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

const response = await fetch(url);
if (!response.ok) {
  console.error(`${url} が ${response.status} を返しました。`);
  process.exit(1);
}
const events = (await response.json()) as OfficialEvent[];
const lastEnd =
  events
    .map((event) => event.period.end)
    .sort()
    .at(-1) ?? "なし";

const problems: string[] = [];
if (eventMasterRunsOut(events, today, leadDays)) {
  problems.push(
    `${today} から ${leadDays} 日後まで続く公式イベントが ${url} にありません（最後の終了日: ${lastEnd}）。トップページは終了していないイベントだけを出すため、このままでは「開催中・開催予定のイベント」が空になります。`,
  );
}
for (const missing of missingYearlyEvents(events, yearly, today)) {
  problems.push(
    `今年の${missing.name}が ${url} にありません。例年はこの時期までに告知が出ています。告知ページの作りが変わって読めていないおそれがあります。`,
  );
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`${today} の時点で、公開中のイベントは ${lastEnd} まであります。`);
