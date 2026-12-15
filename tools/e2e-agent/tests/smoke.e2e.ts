import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test("トップページが開く", async ({ app, browser }) => {
  await app.open("/");
  await expect(browser.locator("body")).toBeVisible();
  await expect(browser.getByRole("heading", { name: /ポイント計算ツール/ })).toBeVisible();
});

test("イベントなしプランに注文を追加するとポイントが出る", async ({ app, agent }) => {
  await app.open("/");
  await agent.act(
    "イベントを選ばずにプランを作り、商品名「テスト商品」・金額10000円の注文を1件追加してください。ダミーデータだけを使い、問い合わせ送信や外部サイトでの購入はしないでください。",
  );
  await agent.assert("注文1件・合計¥10,000で、獲得予定ポイントが0Pより大きい値で表示されている");
});
