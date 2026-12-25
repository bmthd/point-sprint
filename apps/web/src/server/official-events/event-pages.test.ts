import { expect, test } from "vite-plus/test";
import { periodOf, readSpendTiersRound } from "./event-pages.ts";

test("reads the days of a period and their times", () => {
  expect(periodOf("2026年12月4日(木)20:00～2026年12月11日(木)1:59")).toEqual({
    period: { start: "2026-12-04", end: "2026-12-11" },
    times: { start: "20:00", end: "01:59" },
  });
  expect(periodOf("2026年12月4日(木)～2026年12月11日(木)01:59")).toEqual({
    period: { start: "2026-12-04", end: "2026-12-11" },
  });
  expect(periodOf("2026年12月4日(木)20:00～")).toBeUndefined();
});

// 2027's 新春ポイントアップ祭, in the campaign details as its page showed them on 2026-12-25
// (entry 2026-12-26 10:00〜2027-01-03 23:59 is a separate group and is not read).
const newyearDetails = `
<title>〖楽天市場〗初売り・福袋特集2027｜新春ポイントアップ祭</title>
<div class="ecm-campaign-details-group"><div class="font-weight-700">エントリー期間</div>
<p>2026年12月26日(土)10:00～2027年1月3日(日)23:59</p></div>
<div class="ecm-campaign-details-group"><div class="font-weight-700">ポイントアップ期間</div>
<p>2027年1月1日(金)00:00～2027年1月3日(日)23:59</p></div>
<div class="ecm-campaign-details-group"><div class="font-weight-700">キャンペーン特典</div>
<div>特典内容</div>
<p>5,000円(税込)以上でポイント2倍(通常ポイント1倍+特典ポイント1倍)</p>
<p>10,000円(税込)以上でポイント3倍(通常ポイント1倍+特典ポイント2倍)</p>
<p>30,000円(税込)以上でポイント5倍(通常ポイント1倍+特典ポイント4倍)</p>
<p>45,000円(税込)以上でポイント7倍(通常ポイント1倍+特典ポイント6倍)</p>
<div class="font-weight-700">獲得上限ポイント数</div>
<p>5,000ポイント(期間限定)</p></div>`;

test("reads the 新春ポイントアップ祭 period, tiers and cap", () => {
  expect(readSpendTiersRound(newyearDetails)).toEqual({
    period: { start: "2027-01-01", end: "2027-01-03" },
    times: { start: "00:00", end: "23:59" },
    tiers: [
      { minAmount: 5000, rate: 1 },
      { minAmount: 10000, rate: 2 },
      { minAmount: 30000, rate: 4 },
      { minAmount: 45000, rate: 6 },
    ],
    cap: 5000,
  });
});

test("reads no 新春ポイントアップ祭 round from a page without its details", () => {
  expect(readSpendTiersRound("<title>新春ポイントアップ祭</title>")).toBeUndefined();
  const wrong = newyearDetails.replaceAll("特典ポイント6倍", "特典ポイント5倍");
  expect(readSpendTiersRound(wrong)).toBeUndefined();
});
