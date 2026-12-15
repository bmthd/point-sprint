import {
  type Benefit,
  type CalculationResult,
  type Order,
  type Plan,
  type Shop,
  deepEqual,
  taxIncludedTarget,
} from "@workspaces/domain";
import {
  Badge,
  Box,
  Button,
  Card,
  Flex,
  List,
  Switch,
  Text,
  VisuallyHidden,
  dataAttr,
} from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { useId, useMemo, useRef } from "react";
import {
  calculatedPlanAtom,
  orderAtom,
  planAtom,
  planResultAtom,
  shopAtom,
} from "#/state/derived.ts";
import { toggleHoldAtom } from "#/state/plan-operations.ts";
import { monthDay } from "#/ui/dates.ts";
import { pointsText, yen } from "#/ui/format.ts";
import {
  HOLD_HINT,
  OrdersHeading,
  SaveFailedAlert,
  orderCardPoints,
  orderShopName,
  useOrderConfirm,
  useSaveOrderChange,
} from "#/routes/(plan)/-order-shared.tsx";

type RowProps = {
  planId: string;
  orderId: string;
  holdHintId: string;
  onEdit: (orderId: string) => void;
  onDelete: (orderId: string) => void;
};

/**
 * One order: 購入決定, its shop, amount and points, and 「削除」. A held order stays where it is,
 * one step to the right on a sunken row, with the points it would get once counted struck through.
 */
function BoardOrderRow({ planId, orderId, holdHintId, onEdit, onDelete }: RowProps) {
  const order = useAtomValue(orderAtom({ planId, orderId }));
  const benefits = useAtomValue(
    selectAtom(calculatedPlanAtom(planId), calculatedBenefits, deepEqual),
  );
  const pointsSelector = useMemo(() => pointsOfOrder(order, benefits), [order, benefits]);
  const points = useAtomValue(selectAtom(planResultAtom(planId), pointsSelector));
  const outsideSelector = useMemo(() => isOutsidePeriod(orderId), [orderId]);
  const outside = useAtomValue(selectAtom(planResultAtom(planId), outsideSelector));
  const hasShopAround = useAtomValue(selectAtom(planResultAtom(planId), withShopAround));
  const savedShopName = useAtomValue(selectAtom(shopAtom(order?.shopId ?? ""), selectShopName));
  const toggleHold = useSetAtom(toggleHoldAtom);
  const save = useSaveOrderChange();
  if (!order) return null;
  const held = order.onHold;
  const shopName = orderShopName(order, savedShopName);
  const amount = order.lineItems.reduce((sum, item) => sum + taxIncludedTarget(item), 0);

  return (
    <List.Item
      data-held={dataAttr(held)}
      borderTopWidth="1px"
      _first={{ borderTopWidth: "0" }}
      css={{ "&[data-held]": { bg: "bg.subtle" } }}
    >
      <Flex
        data-held={dataAttr(held)}
        align="center"
        gap="sm"
        px="3"
        py="2"
        // A held order is indented one step, where it is in the list.
        css={{ "&[data-held]": { ps: "9" } }}
      >
        <Switch
          size="sm"
          colorScheme="primary"
          flex="none"
          checked={!held}
          inputProps={{
            "aria-label": `${shopName}の注文を購入決定`,
            "aria-describedby": holdHintId,
          }}
          onChange={() => save(toggleHold({ planId, orderId }))}
        />
        <Box flex="1" minW="0">
          <Button
            variant="ghost"
            colorScheme="gray"
            size="lg"
            px="2"
            ms="-2"
            maxW="full"
            justifyContent="flex-start"
            aria-label={`${shopName}の注文を編集`}
            onClick={() => onEdit(orderId)}
          >
            <Text as="span" lineClamp={1} textAlign="start">
              {shopName}
            </Text>
          </Button>
          {outside ? (
            <Text fontSize="xs" color="warning.fg" mt="0.5">
              {outsideText(order.date, hasShopAround)}
            </Text>
          ) : null}
        </Box>
        {held ? (
          <Badge variant="outline" colorScheme="gray" fullRounded flex="none">
            保留
          </Badge>
        ) : null}
        <Flex direction="column" align="flex-end" flex="none" fontVariantNumeric="tabular-nums">
          <Text as="span">{yen(amount)}</Text>
          <Text
            as="span"
            data-held={dataAttr(held)}
            fontSize="sm"
            fontWeight="bold"
            color="primary.fg"
            css={{ "&[data-held]": { color: "fg.muted", textDecoration: "line-through" } }}
          >
            {held ? <VisuallyHidden>含めた場合 </VisuallyHidden> : null}
            {pointsText(points)}
          </Text>
        </Flex>
        <Button
          variant="outline"
          colorScheme="danger"
          size="lg"
          flex="none"
          aria-label={`${shopName}の注文を削除`}
          onClick={() => onDelete(orderId)}
        >
          削除
        </Button>
      </Flex>
    </List.Item>
  );
}

/**
 * The plan's orders in the plan's order. Holding an order keeps it in its place and leaves it out
 * of the calculation; releasing it counts it again at once.
 */
export function BoardOrderList({
  planId,
  onEdit,
}: {
  planId: string;
  onEdit: (orderId: string) => void;
}) {
  const orders = useAtomValue(selectAtom(planAtom(planId), orderMetadata, deepEqual));
  const heading = useRef<HTMLHeadingElement>(null);
  const holdHintId = useId();
  const { askDelete, dialog } = useOrderConfirm(planId, heading, orders.length);

  return (
    <Flex as="section" aria-label="注文のリスト" direction="column" gap="sm">
      <OrdersHeading orders={orders} headingRef={heading} />
      <VisuallyHidden id={holdHintId}>{HOLD_HINT}</VisuallyHidden>
      <SaveFailedAlert />
      {orders.length === 0 ? (
        <Text fontSize="sm" color="fg.muted">
          まだ注文がありません。上の欄から追加できます。
        </Text>
      ) : (
        <Card.Root>
          <List.Root gap="0">
            {orders.map((order) => (
              <BoardOrderRow
                key={order.id}
                planId={planId}
                orderId={order.id}
                holdHintId={holdHintId}
                onEdit={onEdit}
                onDelete={askDelete}
              />
            ))}
          </List.Root>
        </Card.Root>
      )}
      {dialog}
    </Flex>
  );
}

const orderMetadata = (plan: Plan | undefined) =>
  plan?.orders.map(({ id, onHold }) => ({ id, onHold })) ?? [];
const calculatedBenefits = (plan: Plan | undefined) => plan?.benefits ?? [];
const selectShopName = (shop: Shop | undefined) => shop?.name;
/** A counted order's points, or the points a held order would get once counted. */
const pointsOfOrder =
  (order: Order | undefined, benefits: Benefit[]) => (result: CalculationResult | undefined) =>
    orderCardPoints(order, benefits, result).total;
function isOutsidePeriod(orderId: string) {
  return (result: CalculationResult | undefined) =>
    (result?.warnings ?? []).some(
      (warning) => warning.type === "order-outside-period" && warning.orderId === orderId,
    );
}

/** Why an order outside the plan's period gets less, as the plan's warnings say it. */
function outsideText(date: string, hasShopAround: boolean) {
  return `期間外の注文です（${monthDay(date)}）。${hasShopAround ? "マラソンの対象外です。" : ""}`;
}
const withShopAround = (result: CalculationResult | undefined) =>
  (result?.shopAroundOutlook ?? null) !== null;
