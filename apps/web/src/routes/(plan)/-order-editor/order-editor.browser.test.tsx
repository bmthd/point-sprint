import {
  calculateAll,
  updateOrder,
  type Benefit,
  BOOKS_SPU_ID,
  KOBO_SPU_ID,
  type Order,
  type Plan,
  type Shop,
  DEFAULT_ACCOUNT_ID,
  spuIdsIn,
} from "@workspaces/domain";
import { beforeEach, expect, test, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { createMemoryRepository } from "#/storage/memory-repository.ts";
import {
  PLAN,
  baseBenefit,
  enterShop,
  makePlan,
  marathon,
  marathonPlan,
  order,
  orderId,
  renderPlanHome,
  shopField,
  shopId,
  shops,
  spuBenefit,
  tapCard,
  chooseTaxRate,
  enterByUrl,
  openConditions,
  urlField,
} from "#/routes/(plan)/-test-fixtures.tsx";

beforeEach(async () => {
  await page.viewport(390, 844);
});

let currentRepository: ReturnType<typeof createMemoryRepository> | undefined;
const repository = () => {
  if (!currentRepository) throw new Error("no repository");
  return currentRepository;
};
const stored = async () => (await repository().plans.get(PLAN))?.orders ?? [];
const storedShop = async (id: string) => (await repository().shops.list()).find((s) => s.id === id);

async function renderWith(plan: Plan = marathonPlan(), withShops: Shop[] = shops) {
  currentRepository = createMemoryRepository({ shops: withShops, plans: [plan] });
  return renderPlanHome(currentRepository);
}

type Screen = Awaited<ReturnType<typeof renderWith>>;

/** Opens the sheet from the bottom bar. */
async function openAdd(screen: Screen) {
  await screen.getByRole("button", { name: "注文を追加" }).click();
  const sheet = screen.getByRole("dialog", { name: "注文を追加" });
  await expect.element(sheet).toBeVisible();
  return sheet;
}

const amountOf = (sheet: ReturnType<Screen["getByRole"]>) => sheet.getByLabelText("金額（税込）");
const preview = () => page.getByRole("status", { name: "ポイントの目安" });

async function fillOrder(
  sheet: ReturnType<Screen["getByRole"]>,
  values: { shop?: string; amount: string; name?: string },
) {
  if (values.shop) await enterShop(sheet, values.shop);
  await openConditions(sheet);
  await sheet.getByLabelText("注文日").fill("2026/10/05");
  await amountOf(sheet).fill(values.amount);
  if (values.name) await sheet.getByRole("textbox", { name: /^商品名/ }).fill(values.name);
}

test("adds unnamed orders without adding shop choices", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { amount: "3300", name: "洗濯洗剤" });
  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).length).toBe(5);
  const first = (await stored()).at(-1);
  if (!first) throw new Error("missing order");
  expect(first.shopId).toBeUndefined();
  expect(await repository().shops.list()).toHaveLength(shops.length);
  const second = await openAdd(screen);
  await expect.element(shopField(second)).toHaveValue("");
  await fillOrder(second, { amount: "1500", name: "コーヒー豆" });
  await second.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).length).toBe(6);
  expect((await stored()).at(-1)?.shopId).toBeUndefined();
  expect(await repository().shops.list()).toHaveLength(shops.length);
  await expect.element(screen.getByText("洗濯洗剤", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("コーヒー豆", { exact: true })).toBeVisible();
});

test("an unnamed order can choose Kobo without creating a shop", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await openConditions(sheet);
  await sheet.getByLabelText("購入先", { exact: true }).selectOptions("rakuten-kobo");
  await fillOrder(sheet, { amount: "1500" });
  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).length).toBe(5);
  expect((await stored()).at(-1)).toMatchObject({ channel: "rakuten-kobo", shopTags: [] });
  expect((await stored()).at(-1)).not.toHaveProperty("shopId");
  expect(await repository().shops.list()).toHaveLength(shops.length);
});

test("clearing a registered shop clears its 39shop mark", async () => {
  const marked = shops.map((shop, index): Shop =>
    index === 0 ? { ...shop, tags: ["39shop"] } : shop,
  );
  const screen = await renderWith(marathonPlan(), marked);
  const sheet = await openAdd(screen);
  await enterShop(sheet, "ショップ0");
  await openConditions(sheet);
  await expect.element(sheet.getByRole("checkbox", { name: "39ショップ" })).toBeChecked();
  await enterShop(sheet, "");
  await expect.element(sheet.getByRole("checkbox", { name: "39ショップ" })).not.toBeChecked();
  await fillOrder(sheet, { amount: "1500" });
  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).length).toBe(5);
  expect((await stored()).at(-1)?.shopTags).toEqual([]);
});

test("adds an order and closes", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  // On a phone the keyboard would cover the sheet.
  await expect.element(amountOf(sheet)).not.toHaveFocus();
  await expect.element(sheet.getByLabelText("注文日")).toHaveValue("2026/10/09");

  await fillOrder(sheet, { shop: "ショップ4", amount: "3,300", name: "洗濯洗剤" });
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect.element(sheet).not.toBeInTheDocument();
  await expect.poll(async () => (await stored()).length).toBe(5);
  expect((await stored()).at(-1)).toMatchObject({
    shopId: shopId(4),
    date: "2026-10-05",
    onHold: false,
    tags: [],
    lineItems: [{ name: "洗濯洗剤", unitPrice: 3300, quantity: 1, taxRate: 0.1, discount: 0 }],
  });
  await expect.element(screen.getByRole("button", { name: "注文を追加" })).toHaveFocus();
});

test("clear empties the inputs without adding the order, and can be undone", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "3300", name: "洗濯洗剤" });
  await sheet.getByRole("button", { name: "クリア" }).click();

  await expect.element(sheet).toBeVisible();
  await expect.element(amountOf(sheet)).toHaveValue("");
  await expect.element(amountOf(sheet)).not.toHaveFocus();
  await expect.element(sheet.getByRole("textbox", { name: /^商品名/ })).toHaveValue("");
  await expect.element(shopField(sheet)).toHaveValue("");
  expect(await stored()).toHaveLength(4);

  // A press meant for 「追加する」 can be taken back.
  await screen.getByRole("button", { name: "元に戻す" }).click();
  await expect.element(amountOf(sheet)).toHaveValue("3300");
  await expect.element(sheet.getByRole("textbox", { name: /^商品名/ })).toHaveValue("洗濯洗剤");
  await expect.element(shopField(sheet)).toHaveValue("ショップ4");
  await sheet.getByRole("button", { name: "クリア" }).click();
  await expect.element(amountOf(sheet)).toHaveValue("");

  await fillOrder(sheet, { shop: "ショップ5", amount: "1200" });
  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect
    .poll(async () => (await stored()).map((saved) => saved.shopId).slice(4))
    .toEqual([shopId(5)]);
});

test("invalid price is not saved", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "12a" });
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect.element(amountOf(sheet)).toHaveAttribute("aria-invalid", "true");
  await expect.element(sheet.getByText("金額は0以上の整数で入れてください")).toBeVisible();
  // A screen reader reads the error with the field, which takes the focus.
  await expect
    .element(amountOf(sheet))
    .toHaveAccessibleDescription("金額は0以上の整数で入れてください");
  await expect.element(amountOf(sheet)).toHaveFocus();
  await expect.element(sheet).toBeVisible();

  await enterShop(sheet, "");
  await amountOf(sheet).fill("");
  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.element(sheet.getByText("金額を入れてください")).toBeVisible();
  // The first field with an error on screen takes the focus.
  await expect.element(amountOf(sheet)).toHaveFocus();
  expect(await stored()).toHaveLength(4);
});

test("tax-exempt item uses the same base amount", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "2980" });
  // 10% tax: ¥2,980 − floor(2,980 × 10 / 110) = ¥2,710 before tax.
  await expect.element(preview()).toMatchTextContent("税抜 ¥2,710");

  const exempt = sheet.getByRole("radio", { name: "非課税" });
  await chooseTaxRate(sheet, "非課税");
  await expect.element(exempt).toBeChecked();
  await expect.element(sheet.getByRole("radio", { name: "10%" })).not.toBeChecked();
  await expect.element(preview()).toMatchTextContent("税抜 ¥2,980");

  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).at(-1)?.lineItems[0]?.taxRate).toBe(0);
});

const repeatBenefit: Benefit = {
  ...baseBenefit,
  kind: "rate-bonus",
  id: "b0000000-0000-4000-8000-000000000010",
  category: "campaign",
  label: "リピート購入",
  conditions: { orderTags: ["repeat"] },
  params: { rate: 1, roundingUnit: "item" },
};

test("repeat chip sets the order tag", async () => {
  const screen = await renderWith(makePlan([baseBenefit, repeatBenefit], []));
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "11000" });
  await expect.element(preview()).toMatchTextContent("この注文単体で 100P（税抜 ¥10,000 × 1%）");

  const chip = sheet.getByRole("checkbox", { name: /^リピート購入/ });
  await expect.element(chip).toHaveAccessibleName("リピート購入 +1");
  await tapCard(chip);
  await expect.element(chip).toBeChecked();
  await expect.element(preview()).toMatchTextContent("この注文単体で 200P（税抜 ¥10,000 × 2%）");

  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).at(-1)?.tags).toEqual(["repeat"]);
});

const brandDayBenefit: Benefit = {
  ...baseBenefit,
  kind: "spend-tiers",
  id: "b0000000-0000-4000-8000-000000000011",
  category: "campaign",
  label: "ブランドデー",
  conditions: { orderTags: ["brand-day"] },
  params: {
    tiers: [
      { minAmount: 0, rate: 2 },
      { minAmount: 30000, rate: 4 },
    ],
    cap: 4000,
    roundingUnit: "item",
  },
};

test("brand day is asked only in a plan that has it, and its tag is kept beside the repeat one", async () => {
  const without = await renderWith(makePlan([baseBenefit, repeatBenefit], []));
  const plain = await openAdd(without);
  await openConditions(plain);
  await expect.element(plain.getByRole("checkbox", { name: /^リピート購入/ })).toBeVisible();
  await expect
    .element(plain.getByRole("checkbox", { name: /^ブランドデー対象/ }))
    .not.toBeInTheDocument();

  const screen = await renderWith(makePlan([baseBenefit, repeatBenefit, brandDayBenefit], []));
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "11000" });
  await expect.element(preview()).toMatchTextContent("この注文単体で 100P（税抜 ¥10,000 × 1%）");
  await tapCard(sheet.getByRole("checkbox", { name: /^リピート購入/ }));
  const chip = sheet.getByRole("checkbox", { name: /^ブランドデー対象/ });
  await tapCard(chip);
  await expect.element(chip).toBeChecked();
  // ¥11,000 is under ¥30,000, so +2倍; with +1倍 for リピート購入 that is 4%.
  await expect.element(preview()).toMatchTextContent("この注文単体で 400P（税抜 ¥10,000 × 4%）");

  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).at(-1)?.tags).toEqual(["repeat", "brand-day"]);
});

test("24-hour chip sets the order tag", async () => {
  const benefit: Benefit = {
    ...repeatBenefit,
    id: "b0000000-0000-4000-8000-000000000011",
    label: "24時間限定",
    conditions: { orderTags: ["24h"] },
    params: { rate: 9, roundingUnit: "item" },
  };
  const screen = await renderWith(makePlan([baseBenefit, benefit], []));
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "11000" });

  const chip = sheet.getByRole("checkbox", { name: /^24時間限定/ });
  await expect.element(chip).toHaveAccessibleName("24時間限定 +9");
  await tapCard(chip);
  await expect.element(preview()).toMatchTextContent("この注文単体で 1,000P（税抜 ¥10,000 × 10%）");

  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await stored()).at(-1)?.tags).toEqual(["24h"]);
});

test("39shop chip marks the shop", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "3300" });
  const chip = sheet.getByRole("checkbox", { name: /^39ショップ/ });
  await expect.element(chip).not.toBeChecked();
  await tapCard(chip);
  await expect.element(chip).toBeChecked();
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect.poll(async () => (await storedShop(shopId(4)))?.tags).toEqual(["39shop"]);
  expect((await stored()).at(-1)?.shopId).toBe(shopId(4));
});

test("preview shows the next shop count and points", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "11,000" });

  // ¥10,000 before tax at 通常 1 + SPU 2 + marathon 4 (5 shops) = 7%.
  await expect.element(preview()).toMatchTextContent("5店舗目としてカウント");
  await expect.element(preview()).toMatchTextContent("この注文単体で 700P（税抜 ¥10,000 × 7%）");
  // The four other orders of ¥10,000 each go from +3倍 to +4倍.
  await expect.element(preview()).toMatchTextContent("ほかの注文 +400P（買い回りが +1倍）");

  // A shop that already counts adds no shop.
  await enterShop(sheet, "ショップ0");
  await expect.element(preview()).toMatchTextContent("この注文単体で 600P（税抜 ¥10,000 × 6%）");
  await expect.element(preview()).not.toMatchTextContent("店舗目");
  await expect.element(preview()).not.toMatchTextContent("買い回り");
});

test("pasting an Ichiba URL selects the matching shop", async () => {
  const withCode = shops.map((shop, index) =>
    index === 4 ? { ...shop, shopCode: "shop-four", tags: ["39shop" as const] } : shop,
  );
  const screen = await renderWith(marathonPlan(), withCode);
  const sheet = await openAdd(screen);
  const readText = vi
    .spyOn(navigator.clipboard, "readText")
    .mockResolvedValue(
      "ブレンドコーヒー豆 500g\n[楽天] #Rakuten" +
        "ichiba\nhttps://item.rakuten.co.jp/shop-four/item-1/",
    );

  await enterByUrl(sheet);
  await sheet.getByRole("button", { name: "貼り付け" }).click();
  await expect.element(urlField(sheet)).toHaveValue("https://item.rakuten.co.jp/shop-four/item-1/");
  await expect.element(shopField(sheet)).toHaveValue("ショップ4");
  await openConditions(sheet);
  await expect.element(sheet.getByRole("checkbox", { name: /^39ショップ/ })).toBeChecked();
  readText.mockRestore();

  // A code that is not in the registry starts a new shop with that code.
  await urlField(sheet).fill("https://item.rakuten.co.jp/coffee-beans/x/");
  // A shop no one has saved: its name is in the shop field, to be kept or changed.
  await expect.element(shopField(sheet)).toHaveValue("coffee-beans");
  await expect.element(sheet.getByLabelText("購入先")).toHaveValue("rakuten-ichiba");
  await sheet.getByLabelText("注文日").fill("2026/10/05");
  await amountOf(sheet).fill("1000");
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect.poll(async () => (await stored()).length).toBe(5);
  const saved = (await repository().shops.list()).find((shop) => shop.name === "coffee-beans");
  expect(saved).toMatchObject({ channel: "rakuten-ichiba", shopCode: "coffee-beans", tags: [] });
  expect((await stored()).at(-1)?.shopId).toBe(saved?.id);
  expect((await stored()).at(-1)?.lineItems[0]?.url).toBe(
    "https://item.rakuten.co.jp/coffee-beans/x/",
  );
});

test("a URL that names no shop is described and does not mark the field invalid", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  const url = await enterByUrl(sheet);
  await url.fill("https://example.com/item");
  await expect.element(url).toHaveAccessibleDescription("このURLからはショップを選べません");
  await expect.element(url).not.toHaveAttribute("aria-invalid");
});

test("a URL that is not a web address is an error, and nothing is saved", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "1000" });
  const url = await enterByUrl(sheet);
  await url.fill("item.rakuten.co.jp/shop/item/");
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect.element(url).toHaveAttribute("aria-invalid", "true");
  await expect
    .element(url)
    .toHaveAccessibleDescription("商品のURLは https:// で始まる形で入れてください");
  await expect.element(url).toHaveFocus();
  expect(await stored()).toHaveLength(4);

  // The error follows each input once it is shown.
  await url.fill("https://item.rakuten.co.jp/shop/item/");
  await expect.element(url).not.toHaveAttribute("aria-invalid");
});

test("editing an order shows its stored URL and keeps it", async () => {
  const url = "https://item.rakuten.co.jp/shop-one/item-9/";
  const withUrl = order(1);
  const [item] = withUrl.lineItems;
  if (!item) throw new Error("no item");
  const plan = marathonPlan([order(0), { ...withUrl, lineItems: [{ ...item, url }] }]);
  const screen = await renderWith(plan);
  const card = screen.getByRole("listitem").filter({ hasText: "ショップ1" });
  await card.getByRole("button", { expanded: false }).first().click();
  await card.getByRole("button", { name: "編集" }).click();

  const sheet = screen.getByRole("dialog", { name: "注文を編集" });
  await expect.element(urlField(sheet)).toHaveValue(url);
  await amountOf(sheet).fill("5500");
  await sheet.getByRole("button", { name: "保存する" }).click();
  await expect.poll(async () => (await stored())[1]?.lineItems[0]?.unitPrice).toBe(5500);
  expect((await stored())[1]?.lineItems[0]?.url).toBe(url);
});

test("details set quantity, coupon, shop rate, hold and another item", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "1100", name: "洗剤" });

  await sheet.getByLabelText("数量").fill("3");
  await sheet.getByLabelText("クーポン値引額（税込）").fill("300");
  await sheet.getByRole("spinbutton", { name: /^独自倍率/ }).fill("2");
  const hold = sheet.getByRole("switch", { name: "保留（計算から外す）" });
  // The whole row is the switch's label, so the tap target is the row's height. Sizes are read
  // from the elements: no matcher measures them, and rounded, as layout can leave a 44px row a
  // hair under 44.
  const row = hold.element().closest("label");
  expect(Math.round(row?.getBoundingClientRect().height ?? 0)).toBeGreaterThanOrEqual(44);
  await sheet.getByText("保留（計算から外す）").click();
  await expect.element(hold).toBeChecked();
  (hold.element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  await expect.element(hold).not.toBeChecked();
  await userEvent.keyboard(" ");
  await expect.element(hold).toBeChecked();
  await sheet.getByRole("button", { name: "＋ 同じショップの商品を追加" }).click();

  const second = sheet.getByRole("group", { name: "商品2" });
  await expect.element(second).toBeVisible();
  await second.getByLabelText("商品名").fill("柔軟剤");
  await second.getByLabelText("金額（税込）").fill("550");
  await second.getByRole("combobox", { name: "税率" }).selectOptions("8%");
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect.poll(async () => (await stored()).length).toBe(5);
  expect((await stored()).at(-1)).toMatchObject({
    onHold: true,
    lineItems: [
      { name: "洗剤", unitPrice: 1100, quantity: 3, discount: 300, shopPointRate: 2, taxRate: 0.1 },
      { name: "柔軟剤", unitPrice: 550, quantity: 1, discount: 0, taxRate: 0.08 },
    ],
  });
});

test("an invalid amount of another item is described on its field", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "1000" });
  await sheet.getByRole("button", { name: "＋ 同じショップの商品を追加" }).click();
  const second = sheet.getByRole("group", { name: "商品2" });
  await second.getByLabelText("金額（税込）").fill("12a");
  await sheet.getByRole("button", { name: "追加する" }).click();

  const amount = second.getByLabelText("金額（税込）");
  await expect.element(amount).toHaveAttribute("aria-invalid", "true");
  await expect.element(amount).toHaveAccessibleDescription("金額は0以上の整数で入れてください");
  await expect.element(amount).toHaveFocus();
  expect(await stored()).toHaveLength(4);
});

test("a coupon larger than the item is not saved", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "1000" });
  await sheet.getByLabelText("クーポン値引額（税込）").fill("1001");
  await sheet.getByRole("button", { name: "追加する" }).click();

  await expect
    .element(sheet.getByLabelText("クーポン値引額（税込）"))
    .toHaveAttribute("aria-invalid", "true");
  await expect
    .element(sheet.getByLabelText("クーポン値引額（税込）"))
    .toHaveAccessibleDescription("クーポン値引額は、金額に数量を掛けた額以下で入れてください");
  expect(await stored()).toHaveLength(4);
});

test("editing an order from its card saves the changes", async () => {
  const screen = await renderWith();
  const card = screen.getByRole("listitem").filter({ hasText: "ショップ1" });
  await card.getByRole("button", { expanded: false }).first().click();
  await card.getByRole("button", { name: "編集" }).click();

  const sheet = screen.getByRole("dialog", { name: "注文を編集" });
  await expect.element(sheet).toBeVisible();
  await expect.element(amountOf(sheet)).toHaveValue("11000");
  await expect.element(amountOf(sheet)).not.toHaveFocus();
  await expect.element(shopField(sheet)).toHaveValue("ショップ1");
  await expect.element(sheet.getByRole("button", { name: "クリア" })).not.toBeInTheDocument();
  // Editing the order does not add a shop: the order's own figures only.
  await expect.element(preview()).toMatchTextContent("この注文単体で 600P（税抜 ¥10,000 × 6%）");

  await expect.element(preview()).toMatchTextContent("プラン合計 +0P");
  await amountOf(sheet).fill("5,500");
  await expect.element(preview()).toMatchTextContent("プラン合計 −300P");
  await sheet.getByRole("button", { name: "保存する" }).click();
  await expect.element(sheet).not.toBeInTheDocument();

  await expect.poll(async () => (await stored())[1]?.lineItems[0]?.unitPrice).toBe(5500);
  const saved = (await stored())[1];
  expect(saved?.id).toBe(orderId(1));
  expect(saved?.lineItems[0]?.id).toBe(order(1).lineItems[0]?.id);
  expect(await stored()).toHaveLength(4);
});

test("dragging the fields scrolls the sheet, and only the header drags it closed", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await openConditions(sheet);
  await userEvent.dragAndDrop(
    sheet.getByRole("group", { name: "税率" }),
    sheet.getByRole("button", { name: "追加する" }),
  );
  await expect.element(sheet).toBeVisible();

  await userEvent.dragAndDrop(
    sheet.getByRole("heading", { name: "注文を追加" }),
    sheet.getByRole("button", { name: "追加する" }),
  );
  await expect.element(sheet).not.toBeInTheDocument();
});

test("closing the sheet saves nothing", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  await fillOrder(sheet, { shop: "ショップ4", amount: "3300" });
  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect.element(sheet).not.toBeInTheDocument();

  await openAdd(screen);
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("dialog")).not.toBeInTheDocument();
  expect(await stored()).toHaveLength(4);
});

test("on a desktop an edit= opens a multi-item order in a dialog", async () => {
  await page.viewport(1280, 900);
  const plan = makePlan(
    [baseBenefit, spuBenefit, ...marathon],
    [order(0, { items: 2 }), order(1), order(2), order(3)],
  );
  currentRepository = createMemoryRepository({ shops, plans: [plan] });
  const screen = await renderPlanHome(currentRepository, `/plan?id=${PLAN}&edit=${orderId(0)}`);

  const dialog = screen.getByRole("dialog", { name: "注文を編集" });
  await expect.element(dialog).toBeVisible();
  await expect.element(amountOf(dialog).first()).toHaveFocus();
  const second = dialog.getByRole("group", { name: "商品2" });
  await expect.element(second.getByLabelText("金額（税込）")).toHaveValue("11000");
  await second.getByLabelText("金額（税込）").fill("2200");
  await dialog.getByRole("button", { name: "保存する" }).click();
  await expect.element(dialog).not.toBeInTheDocument();

  await expect
    .poll(async () => (await stored())[0]?.lineItems.map((item) => item.unitPrice))
    .toEqual([11000, 2200]);
});

test("the sheet opened again with the forward button closes back to the plan", async () => {
  const screen = await renderWith();
  const sheet = await openAdd(screen);
  screen.router.history.back();
  await expect.element(sheet).not.toBeInTheDocument();
  screen.router.history.forward();
  await expect.element(sheet).toBeVisible();

  await sheet.getByRole("button", { name: "閉じる" }).click();
  await expect.element(sheet).not.toBeInTheDocument();
  expect(screen.router.state.location.search).toEqual({ id: PLAN });
  // Back on the plan's own entry, not a copy of it left after the sheet's entry.
  expect(screen.router.history.canGoBack()).toBe(false);
});

test("an edit= for an order that does not exist is dropped from the URL", async () => {
  currentRepository = createMemoryRepository({ shops, plans: [marathonPlan()] });
  const screen = await renderPlanHome(currentRepository, `/plan?id=${PLAN}&edit=${orderId(9)}`);
  await expect.poll(() => screen.router.state.location.search).toEqual({ id: PLAN });
  expect(screen.router.history.length).toBe(1);
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
});

/** The SPU of the plan's account in October as stored. */
const storedSpu = async () =>
  spuIdsIn(await repository().spuMonths.list(), DEFAULT_ACCOUNT_ID, "2026-10");

test("a Books order of 3,000円 or more turns the Books SPU on for the month", async () => {
  const screen = await renderWith(makePlan([...marathon], []));
  const sheet = await openAdd(screen);
  await openConditions(sheet);
  await sheet.getByLabelText("購入先", { exact: true }).selectOptions("rakuten-books");
  await fillOrder(sheet, { amount: "3000" });
  await sheet.getByRole("button", { name: "追加する" }).click();
  await expect.poll(async () => (await storedSpu()).has(BOOKS_SPU_ID)).toBe(true);
  expect((await storedSpu()).has(KOBO_SPU_ID)).toBe(false);
});

test("an achieved SPU that is off is warned about", async () => {
  const { shopId: _shopId, ...common } = order(0);
  const unnamed: Order = { ...common, channel: "rakuten-books", shopTags: [] };
  await renderWith(makePlan([...marathon], [unnamed]));
  await expect
    .element(
      page.getByText(
        "楽天ブックスで 3,000円以上の注文がありますが、10月の SPU の楽天ブックスが OFF です。",
      ),
    )
    .toBeVisible();
});

for (const capped of [true, false]) {
  test(`preview explains the tenth shop ${capped ? "at the cap" : "below the cap"}`, async () => {
    const nineShops = Array.from({ length: 9 }, (_, index): Shop => ({
      channel: "rakuten-ichiba",
      tags: [],
      updatedAt: "2026-10-05T00:00:00.000Z",
      id: shopId(index),
      name: `ショップ${index}`,
    }));
    const orders = Array.from({ length: 9 }, (_, index) => {
      const existing = order(index);
      return {
        ...existing,
        lineItems: existing.lineItems.map((item) => ({
          ...item,
          unitPrice: capped ? 11000 : 3300,
        })),
      };
    });
    const screen = await renderWith(makePlan([baseBenefit, ...marathon], orders), nineShops);
    const sheet = await openAdd(screen);
    await fillOrder(sheet, { shop: "10店舗目", amount: "1000" });
    await chooseTaxRate(sheet, "8%（食品）");

    await expect.element(preview()).toMatchTextContent("10店舗目としてカウント");
    await expect
      .element(preview())
      .toMatchTextContent(capped ? "プラン合計 +9P" : "プラン合計 +362P");
    await expect
      .element(preview())
      .toMatchTextContent(
        capped
          ? "この注文単体で 80P（税抜 ¥926 × 10% = 92P、上限で 12P 減）"
          : "この注文単体で 92P（税抜 ¥926 × 10%）",
      );
    await expect
      .element(preview())
      .toMatchTextContent(capped ? "ほかの注文 −71P" : "ほかの注文 +270P（買い回りが +1倍）");
    if (capped) {
      await expect
        .element(preview())
        .toMatchTextContent(
          "買い回りは +1倍 になりますが、上限 7,000P に届いているため、ほかの注文の分の 71P がこの注文に移ります",
        );
      await expect.element(preview()).not.toMatchTextContent("（買い回りが");
    } else {
      await expect.element(preview()).not.toMatchTextContent("上限 7,000P");
    }
  });
}

for (const multiAccount of [false, true]) {
  test(`preview shares monthly caps with an effective account when multi-account is ${multiAccount}`, async () => {
    const benefit: Benefit = {
      ...baseBenefit,
      capScope: "month",
      kind: "rate-bonus",
      sharedKey: "monthly-cap",
      params: { rate: 1, cap: 99, roundingUnit: "item" },
    };
    const plan = makePlan([benefit], [order(0)]);
    const other: Plan = {
      ...makePlan([benefit], [order(1)]),
      id: "f0000000-0000-4000-8000-00000000000b",
      accountId: "a0000000-0000-4000-8000-000000000099",
    };
    currentRepository = createMemoryRepository({
      shops,
      plans: [plan, other],
      profile: { multiAccount, updatedAt: plan.updatedAt },
    });
    const screen = await renderPlanHome(currentRepository);
    const sheet = await openAdd(screen);
    await fillOrder(sheet, { shop: "ショップ2", amount: "11000" });

    // 上限の再配分で、このプランは 50P → 66P。別プランの減少は含めない。
    await expect.element(preview()).toMatchTextContent("プラン合計 +16P");
    await expect.element(preview()).toMatchTextContent("この注文単体で 33P");
    await expect.element(preview()).toMatchTextContent("ほかの注文 −17P");
  });
}

for (const [width, cap, expected] of [
  [390, 7000, 270],
  [1280, 7000, 270],
  [390, 100, 190],
] as const) {
  test(`追加シートの増分が確定後の合計差と一致する（幅 ${width}、上限 ${cap}）`, async () => {
    await page.viewport(width, 900);
    const first = order(0);
    first.lineItems[0]!.unitPrice = 10000;
    const plan = makePlan(
      [
        baseBenefit,
        ...marathon.map((benefit) =>
          benefit.kind === "shop-around"
            ? { ...benefit, params: { ...benefit.params, cap } }
            : benefit,
        ),
      ],
      [first],
    );
    const before = calculateAll([plan], shops).get(PLAN)!.total;
    currentRepository = createMemoryRepository({ shops, plans: [plan] });
    const screen = await renderPlanHome(
      currentRepository,
      width === 1280 ? `/plan?id=${PLAN}&edit=new` : undefined,
    );
    const sheet =
      width === 1280 ? screen.getByRole("dialog", { name: "注文を追加" }) : await openAdd(screen);
    if (width === 1280) {
      await enterShop(sheet, "ショップ1");
      await amountOf(sheet).fill("10000");
      await openConditions(sheet);
      await sheet.getByLabelText("注文日").fill("2026/10/05");
    } else {
      await fillOrder(sheet, { shop: "ショップ1", amount: "10000" });
    }
    const status = sheet.getByRole("status", { name: "ポイントの目安" });
    await expect.element(status).toMatchTextContent(`プラン合計 +${expected}P`);
    if (cap === 7000) await expect.element(status).toMatchTextContent("ほかの注文 +90P");
    await sheet.getByRole("button", { name: "追加する" }).click();
    await expect
      .poll(async () => {
        const saved = await repository().plans.get(PLAN);
        return saved
          ? calculateAll([saved], await repository().shops.list()).get(PLAN)!.total - before
          : undefined;
      })
      .toBe(expected);
  });
}

test("日付編集のプレビューも既存注文の倍率変化を含む", async () => {
  const plan = marathonPlan();
  const original = plan.orders[1]!;
  const before = calculateAll([plan], shops).get(PLAN)!.total;
  const changed = { ...original, date: "2026-10-10" };
  const expected = calculateAll([updateOrder(plan, changed)], shops).get(PLAN)!.total - before;
  expect(expected).toBeLessThan(0);
  const screen = await renderWith(plan);
  const card = screen.getByRole("listitem").filter({ hasText: "ショップ1" });
  await card.getByRole("button", { expanded: false }).first().click();
  await card.getByRole("button", { name: "編集" }).click();
  const sheet = screen.getByRole("dialog", { name: "注文を編集" });
  await openConditions(sheet);
  await sheet.getByLabelText("注文日").fill("2026/10/10");
  await expect.element(preview()).toMatchTextContent(`プラン合計 −${Math.abs(expected)}P`);
  await sheet.getByRole("button", { name: "保存する" }).click();
  await expect
    .poll(async () => {
      const saved = await repository().plans.get(PLAN);
      return saved
        ? calculateAll([saved], await repository().shops.list()).get(PLAN)!.total - before
        : undefined;
    })
    .toBe(expected);
});
