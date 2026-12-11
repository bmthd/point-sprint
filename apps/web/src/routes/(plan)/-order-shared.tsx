import { useSpuLossNotice } from "#/routes/(plan)/-spu-loss-notice.tsx";
import {
  type Benefit,
  type BreakdownRow,
  type LineItem,
  type Order,
  POINT_GROUPS,
  type PointGroup,
  pointGroupOf,
  type Shop,
  type CalculationResult,
  orderPoints,
} from "@workspaces/domain";
import { getInput, reset } from "@formisch/react";
import {
  Badge,
  Button,
  EraserIcon,
  Heading,
  Modal,
  Tag,
  Text,
  dataAttr,
  useDisclosure,
  useNotice,
} from "@workspaces/ui";
import { atom, useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import * as derived from "#/state/derived.ts";
import * as planOperations from "#/state/plan-operations.ts";
import type { OrderDraft } from "./-order-form.ts";
import type { OrderForm } from "./-order-form-store.ts";

// What the phone's order cards and the desktop's order list have in common.

/** Rakuten's service and campaign images are served from R2, not kept in the repository. */
const IMAGE_ORIGIN = "https://assets.bmth.dev/point-sprint";

/** A benefit's `imagePath` (`/img/...`) → the URL its image is served from. */
export function imageUrl(imagePath: string) {
  return `${IMAGE_ORIGIN}${imagePath}`;
}

/** One line of an order's breakdown: a point group, or one campaign on its own. */
export type OrderPointRow = {
  key: string;
  group: PointGroup;
  label: string;
  /** The sum of the rates ("+N倍") of the benefits behind the row. */
  rate: number;
  points: number;
};

/**
 * An order's points. A held order gets the ones it would have once counted, so turning 購入決定
 * on and off changes how they are drawn, not what they are.
 */
export type OrderCardPoints = {
  rows: OrderPointRow[];
  total: number;
  /** The sum of the rows' rates. */
  rate: number;
  /** Labels of the campaigns that gave the order points. */
  campaigns: string[];
  /** Each item's points by its id, what is left of them under the caps. */
  itemPoints: Record<string, number>;
};

const groupLabels: Record<Exclude<PointGroup, "campaign">, string> = {
  base: "通常",
  spu: "SPU",
  marathon: "マラソン",
};

/**
 * Groups an order's breakdown rows into the lines shown on its card. A row's rate is the sum of the
 * nominal rates of the benefits behind it, as the calculation gave them (`rates`), and the highest
 * shop rate among the order's items for the shop's own points.
 */
export function orderPointRows(
  rows: BreakdownRow[],
  benefits: Benefit[],
  rates: Record<string, number>,
  lineItems: LineItem[],
): Pick<OrderCardPoints, "rows" | "rate" | "campaigns"> {
  const benefitsById = new Map(benefits.map((benefit) => [benefit.id, benefit]));
  const items = new Map(lineItems.map((item) => [item.id, item]));
  const lines = new Map<string, OrderPointRow & { rates: Map<string, number> }>();
  for (const row of rows) {
    const benefit = row.source === "shop-rate" ? undefined : benefitsById.get(row.source);
    const group = pointGroupOf(benefit ?? "shop-rate");
    const key = group === "campaign" ? row.source : group;
    const line = lines.get(key) ?? {
      key,
      group,
      label: group === "campaign" ? (benefit?.label ?? "ショップ倍率") : groupLabels[group],
      rate: 0,
      points: 0,
      rates: new Map<string, number>(),
    };
    const rate = benefit
      ? (rates[benefit.id] ?? 0)
      : (items.get(row.lineItemId)?.shopPointRate ?? 1) - 1;
    line.points += row.points;
    line.rates.set(row.source, Math.max(line.rates.get(row.source) ?? 0, rate));
    lines.set(key, line);
  }
  const ordered = [...lines.values()]
    .map(({ rates, ...line }) => ({
      ...line,
      rate: [...rates.values()].reduce((sum, rate) => sum + rate, 0),
    }))
    .sort((a, b) => POINT_GROUPS.indexOf(a.group) - POINT_GROUPS.indexOf(b.group));
  return {
    rows: ordered,
    rate: ordered.reduce((sum, line) => sum + line.rate, 0),
    campaigns: ordered.filter((line) => line.group === "campaign").map((line) => line.label),
  };
}

/** An order's points summed into the four point groups. */
export function groupTotalsOf(rows: OrderPointRow[]): Record<PointGroup, number> {
  const totals: Record<PointGroup, number> = { base: 0, spu: 0, marathon: 0, campaign: 0 };
  for (const row of rows) totals[row.group] += row.points;
  return totals;
}

/** The breakdown's points summed by item. */
function itemPointsOf(rows: BreakdownRow[]): Record<string, number> {
  const points: Record<string, number> = {};
  for (const row of rows) points[row.lineItemId] = (points[row.lineItemId] ?? 0) + row.points;
  return points;
}

/** The figures shown for a counted order, or its held estimate. */
export function orderCardPoints(
  order: Order | undefined,
  benefits: Benefit[],
  result: CalculationResult | undefined,
): OrderCardPoints {
  const counted = orderPoints(order, result?.breakdown ?? []);
  const estimate = result?.heldEstimates.find((estimate) => estimate.orderId === order?.id);
  const rows = (estimate?.rows ?? counted.rows).filter((row) => row.points !== 0);
  return {
    ...orderPointRows(
      rows,
      benefits,
      estimate?.rates ?? result?.rates ?? {},
      order?.lineItems ?? [],
    ),
    total: rows.reduce((sum, row) => sum + row.points, 0),
    itemPoints: itemPointsOf(rows),
  };
}

/** Set when saving a change to an order failed; the card list or the desktop list shows it. */
export const orderSaveFailedAtom = atom(false);

/** Saves a change to an order and reports a failure through `orderSaveFailedAtom`. */
export function useSaveOrderChange() {
  const setFailed = useSetAtom(orderSaveFailedAtom);
  return (operation: Promise<unknown>) => {
    setFailed(false);
    operation.catch(() => setFailed(true));
  };
}

/**
 * Scrolls the window down as little as it can to show the bottom of `element`, where an opened
 * order keeps its buttons. It never scrolls the top of `top` off the window.
 */
export function revealBottom(element: Element, top: Element = element) {
  const below = element.getBoundingClientRect().bottom - window.innerHeight;
  if (below <= 0) return;
  const room = Math.max(top.getBoundingClientRect().top, 0);
  window.scrollBy({ top: Math.min(below, room), behavior: "smooth" });
}
/**
 * Saves the order a form describes with its shop (`planOperations.saveOrderDraft`), and resolves to whether
 * it was saved. `setFailed` shows a failure where the screen shows it: the editor in place, the
 * desktop list above its orders (`orderSaveFailedAtom`). A draft that is `undefined` (the form is
 * not valid) counts as a failure.
 */
export function useSaveOrderDraft(planId: string, setFailed: (failed: boolean) => void) {
  const saveOrderDraft = useSetAtom(planOperations.saveOrderDraft);
  const checkSpuLoss = useSpuLossNotice(planId);
  return async (draft: OrderDraft | undefined, isNew: boolean) => {
    setFailed(draft === undefined);
    if (!draft) return false;
    try {
      const change = () => saveOrderDraft({ planId, draft, isNew });
      if (isNew) await change();
      else await checkSpuLoss(change);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };
}

/**
 * 「クリア」 for a new order's fields: `clear` empties them, and a notice offers 「元に戻す」 for a
 * while, so a press meant for 「追加する」 beside it loses nothing. `dismiss` takes the notice away
 * once the fields are gone, as the order is added or the sheet is closed.
 */
export function useClearWithUndo(form: OrderForm, clear: () => void) {
  const notice = useNotice({ duration: 6000, closeStrategy: "button" });
  const id = useId();
  return {
    clear: () => {
      const typed = getInput(form);
      clear();
      notice.close(id);
      notice({
        id,
        title: "入力をクリアしました",
        description: (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              notice.close(id);
              reset(form, { initialInput: typed });
            }}
          >
            元に戻す
          </Button>
        ),
      });
    },
    dismiss: () => notice.close(id),
  };
}

/** 「クリア」 beside 「追加する」. */
export function ClearButton({
  onClick,
  ...props
}: {
  onClick: () => void;
  flex?: string;
  minW?: string;
}) {
  return (
    <Button variant="outline" size="lg" startIcon={<EraserIcon />} onClick={onClick} {...props}>
      クリア
    </Button>
  );
}

export function taxRateLabel(rate: number) {
  return rate === 0 ? "非課税" : `${Math.round(rate * 100)}%`;
}

/** Each choice of a tax rate or of how an order is entered, drawn shorter than 44px and pressed 44px. */
export const segmentPressArea = {
  "& label::before": {
    content: '""',
    position: "absolute",
    insetInline: "0",
    insetBlock: "min(0px, calc((100% - 44px) / 2))",
  },
} as const;

export function taxLabel(items: LineItem[]) {
  return [...new Set(items.map((item) => item.taxRate))].map(taxRateLabel).join("・");
}

export function orderTitle(order: Order) {
  const [first] = order.lineItems;
  const rest = order.lineItems.length - 1;
  return `${first?.name ?? ""}${rest > 0 ? ` 他${rest}点` : ""}`;
}

/** A campaign that gave the order points, as a small display-only chip. */
export function CampaignChip({ children }: { children: ReactNode }) {
  return (
    <Tag as="span" size="sm" variant="outline" fullRounded>
      {children}
    </Tag>
  );
}

/** What turning 購入決定 off does, shown on the column's heading and read with each switch. */
export const HOLD_HINT =
  "オフにすると保留になり、買い回りの店舗数とポイントに数えません。買うか迷っている注文に使います。";

/** An order's position among the counted orders, or 「保留」 for a held order. */
export function OrderBadge({ badge }: { badge: number | null }) {
  return badge === null ? (
    <Badge variant="outline" colorScheme="gray" fullRounded flex="none" justifySelf="center">
      保留
    </Badge>
  ) : (
    <Badge
      colorScheme="mono"
      variant="solid"
      fullRounded
      flex="none"
      justifySelf="center"
      fontVariantNumeric="tabular-nums"
    >
      {badge}
    </Badge>
  );
}

export function HeaderButton(props: {
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="lg"
      colorScheme="gray"
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </Button>
  );
}

/** 「注文 N件（保留 M）」. Focus goes here after an order is deleted. */
export function OrdersHeading({
  orders,
  headingRef,
  id,
  small = false,
}: {
  orders: readonly Pick<Order, "onHold">[];
  headingRef: RefObject<HTMLHeadingElement | null>;
  id?: string;
  /** In the table's header row, among the column labels. */
  small?: boolean;
}) {
  const heldCount = orders.filter((order) => order.onHold).length;
  return (
    <Heading
      as="h2"
      fontSize="md"
      data-small={dataAttr(small)}
      css={{ "&[data-small]": { fontSize: "xs" } }}
      ref={headingRef}
      tabIndex={-1}
      id={id}
    >
      注文{" "}
      <Text
        as="span"
        fontWeight="normal"
        fontSize="sm"
        color="fg.muted"
        css={{ "[data-small] > &": { fontSize: "xs" } }}
      >
        {orders.length}件{heldCount > 0 ? `（保留 ${heldCount}）` : ""}
      </Text>
    </Heading>
  );
}

export function SaveFailedAlert() {
  const failed = useAtomValue(orderSaveFailedAtom);
  return failed ? (
    <Text role="alert" fontSize="sm" color="danger.fg">
      変更を保存できませんでした。もう一度お試しください。
    </Text>
  ) : null;
}

type Confirm = { kind: "delete"; orderId: string } | { kind: "reset" };

/**
 * The confirmation before deleting one order or all of them. After either, focus goes to
 * `headingRef`, since the order (or every order) is gone.
 */
export function useOrderConfirm(
  planId: string,
  headingRef: RefObject<HTMLElement | null>,
  orderCount: number,
) {
  const removeOrder = useSetAtom(planOperations.removeOrder);
  const checkSpuLoss = useSpuLossNotice(planId);
  const clearOrders = useSetAtom(planOperations.clearOrders);
  const save = useSaveOrderChange();
  const { open, onOpen, onClose } = useDisclosure();
  const [confirm, setConfirm] = useState<Confirm>();
  const finalFocus = useRef<HTMLElement | null>(null);

  const ask = (next: Confirm) => {
    setConfirm(next);
    finalFocus.current = null;
    onOpen();
  };
  const askDelete = (orderId: string) => ask({ kind: "delete", orderId });
  const askReset = () => ask({ kind: "reset" });

  const target = useAtomValue(
    derived.order({
      planId,
      orderId: confirm?.kind === "delete" ? confirm.orderId : "",
    }),
  );
  const savedShopName = useAtomValue(selectAtom(derived.shop(target?.shopId ?? ""), shopName));
  const targetShop = orderShopName(target, savedShopName);

  const dialog = (
    <Modal.Root
      open={open}
      title={confirm?.kind === "reset" ? "注文をすべて削除しますか？" : "注文を削除しますか？"}
      body={
        <Text>
          {confirm?.kind === "reset"
            ? `このプランの注文${orderCount}件がすべて消えます。この操作は取り消せません。`
            : `「${targetShop}」の注文が消えます。この操作は取り消せません。`}
        </Text>
      }
      cancel="キャンセル"
      success={{ children: "削除する", colorScheme: "danger" }}
      finalFocusRef={finalFocus}
      onClose={onClose}
      onSuccess={() => {
        if (confirm?.kind === "reset") save(checkSpuLoss(() => clearOrders({ planId })));
        if (confirm?.kind === "delete") {
          save(checkSpuLoss(() => removeOrder({ planId, orderId: confirm.orderId })));
        }
        onClose();
        finalFocus.current = headingRef.current;
      }}
    />
  );
  return { askDelete, askReset, dialog };
}

const shopName = (shop: Shop | undefined) => shop?.name;
export function orderShopName(order: Order | undefined, name: string | undefined) {
  return !order
    ? "不明なショップ"
    : order.shopId === undefined
      ? "ショップ未入力"
      : (name ?? "不明なショップ");
}
