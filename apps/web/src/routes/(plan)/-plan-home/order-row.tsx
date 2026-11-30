// Formisch fields read their signals through getters on objects that keep their identity, so
// React Compiler would memoize what they return and miss every change.
"use no memo";

import { selectAtom } from "jotai/utils";

import { getInput, reset, useField, useForm, validate } from "@formisch/react";
import {
  type LineItem,
  type Order,
  type Shop,
  taxExcludedTarget,
  taxIncludedTarget,
  type Plan,
  type CalculationResult,
  type Benefit,
  deepEqual,
} from "@workspaces/domain";
import {
  Box,
  Collapse,
  Flex,
  Button,
  IconButton,
  List,
  Switch,
  Text,
  VisuallyHidden,
  dataAttr,
  isComposing,
  runKeyAction,
  useCallbackRef,
  GripVerticalIcon,
} from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";
import {
  type KeyboardEvent,
  type RefObject,
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useMemo,
} from "react";
import { grouped, pointsText, rateText, yen } from "#/ui/format.ts";
import { orderAtom, shopAtom, calculatedPlanAtom, planResultAtom } from "#/state/derived.ts";
import { copyOrderAtom, moveOrderAtom, toggleHoldAtom } from "#/state/plan-operations.ts";
import { shopsAtom } from "#/state/query-atoms.ts";
import { openOrderIdAtom } from "#/routes/(plan)/-ui.ts";
import { monthDayWithWeekday } from "#/ui/dates.ts";
import {
  OrderFormSchema,
  type OrderFormInput,
  draftOf,
  hasDetails,
  inputOf,
} from "#/routes/(plan)/-order-form.ts";
import {
  AMOUNT_PATH,
  NAME_PATH,
  type OrderForm,
  useOrderAutofill,
  useFormInput,
} from "#/routes/(plan)/-order-form-store.ts";
import { NEW_SHOP } from "#/routes/(plan)/-order-fields.tsx";
import { useEnterUrl } from "#/routes/(plan)/-order-entry.tsx";
import {
  CampaignChip,
  OrderBadge,
  groupTotalsOf,
  orderCardPoints,
  orderTitle,
  taxLabel,
  orderSaveFailedAtom,
  revealBottom,
  useSaveOrderChange,
  useSaveOrderDraft,
  orderShopName,
} from "#/routes/(plan)/-order-shared.tsx";
import { PointBreakdown } from "#/routes/-point-breakdown.tsx";
import { DraftPreview } from "#/routes/(plan)/-order-editor/order-editor.tsx";
import { ACTION_BUTTON_WIDTH, OrderDetailFields } from "./order-details.tsx";
import {
  AMOUNT_COLUMN,
  AMOUNT_INSET,
  type CommitResult,
  InlineText,
  NAME_INSET,
  POINTS_COLUMN,
  ROW_GAP,
  RowToggle,
  rowToggleCss,
} from "./inline-text.tsx";
import type { DragStart } from "./use-order-drag.ts";

/** What the list shares with its rows without re-rendering them: refs and stable callbacks. */
export type OrderListContext = {
  /** Starts dragging a row by its handle. */
  startDrag: DragStart;
  /** The order whose handle gets the focus back once it has moved. */
  focusAfterMoveRef: RefObject<string | null>;
  /** Says where an order moved, through the list's live region. */
  announce: (message: string) => void;
  /** The id of the text that explains the arrow keys on a handle. */
  handleHintId: string;
  /** The id of the text that explains what turning 購入決定 off does. */
  holdHintId: string;
};

export const OrderListContext = createContext<OrderListContext | null>(null);

const useListContext = () => {
  const context = useContext(OrderListContext);
  if (!context) throw new Error("OrderRow must be rendered inside an OrderTable");
  return context;
};

/**
 * The columns of a row: handle, switch, number, item, amount, points, ⌄. Only the item's column
 * grows and shrinks. The amount and the points are as wide in every row, the add row too, so
 * their edges and the inputs that float over them line up down the table. The points are wide
 * enough to leave a gap between the amount's input and the add row's ⌘ + Enter hint.
 */
export const rowColumns = `24px 56px 36px minmax(0, 1fr) ${AMOUNT_COLUMN} ${POINTS_COLUMN} 44px`;

/**
 * Whether the row edits the order's name and amount itself: one item, bought once, without a
 * coupon. Any other order shows its total on its row, and a line under it for each item
 * (`ItemLines`), whose name and unit price are edited there.
 */
export function isSimpleOrder(order: Order) {
  return !hasDetails(order);
}

/** The form's input as text, its keys sorted: the form and `inputOf` list them in different orders. */
const inputKey = (input: unknown): string =>
  JSON.stringify(input, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );

/** The fields of a saved order, the amount with its thousands separated as it is typed. */
function editInputOf(order: Order, shops: Shop[]): OrderFormInput {
  const input = inputOf(order, shops);
  return {
    ...input,
    items: input.items.map((item) => ({
      ...item,
      unitPrice: grouped(Number(item.unitPrice)),
    })),
  };
}

/**
 * The order's form, shared by the row's name and amount and its opened fields. A change is saved
 * once it is valid (`commit`): a choice at once, typed text when its field is left or Enter is
 * pressed. A change saved elsewhere comes into the fields.
 */
function useOrderEditForm(planId: string, order: Order) {
  const shops = useAtomValue(shopsAtom);
  const saveDraft = useSaveOrderDraft(planId, useSetAtom(orderSaveFailedAtom));
  const form = useForm({ schema: OrderFormSchema, initialInput: editInputOf(order, shops) });
  /** The input last saved, or being saved: the same input is not saved twice. */
  const saved = useRef("");
  // Read once, out of the render: reading every field while the row draws would draw the row
  // again on every change of any of them.
  useLayoutEffect(() => {
    saved.current = inputKey(getInput(form));
  }, [form]);

  const commit = async (): Promise<CommitResult> => {
    const input = getInput(form);
    const json = inputKey(input);
    if (json === saved.current) return "unchanged";
    // A new shop is saved once it has a name.
    if (input.shop === NEW_SHOP && !input.newShopName?.trim() && !input.shopCode) return "pending";
    const previous = saved.current;
    saved.current = json;
    const result = await validate(form);
    const draft = result.success ? draftOf(result.output, shops, order) : undefined;
    if (!draft) {
      saved.current = previous;
      return "invalid";
    }
    if (await saveDraft(draft, false)) return "saved";
    // Not saved: the same input can be saved again.
    saved.current = previous;
    return "failed";
  };
  const latestCommit = useCallbackRef(commit);
  const autofill = useOrderAutofill(form, () => void latestCommit());

  useEffect(() => {
    const next = editInputOf(order, shops);
    const json = inputKey(next);
    if (json === saved.current) return;
    saved.current = json;
    reset(form, { initialInput: next });
  }, [order, shops, form]);

  return { form, commit, latestCommit, autofill };
}

/**
 * Saves a choice as soon as it is made; typed text is saved when its field is left or Enter is
 * pressed. It draws nothing: the fields it watches draw it again, not the row.
 */
function InstantCommit({ form, commit }: { form: OrderForm; commit: () => Promise<CommitResult> }) {
  const instantKey = JSON.stringify([
    useField(form, { path: ["shop"] }).input,
    useField(form, { path: ["channel"] }).input,
    useField(form, { path: ["date"] }).input,
    useField(form, { path: ["items", 0, "taxRate"] }).input,
    useField(form, { path: ["items", 0, "shopPointRate"] }).input,
    useField(form, { path: ["is39"] }).input,
    useField(form, { path: ["repeat"] }).input,
    useField(form, { path: ["brandDay"] }).input,
    useField(form, { path: ["is24h"] }).input,
    useField(form, { path: ["rakutenCard"] }).input,
  ]);
  useEffect(() => {
    // A new shop's name is typed in the shop field: it is saved when the field is left.
    if (getInput(form).shop === NEW_SHOP) return;
    void commit();
  }, [instantKey, commit, form]);
  return null;
}

/**
 * The opened row's fields. Typed text is saved when its field is left or Enter is pressed, a
 * choice as soon as it is made.
 */
function OrderEditor({
  planId,
  orderId,
  form,
  autofill,
  commit,
}: {
  planId: string;
  orderId: string;
  form: OrderForm;
  autofill: ReturnType<typeof useOrderAutofill>;
  commit: () => Promise<CommitResult>;
}) {
  const order = useAtomValue(orderAtom({ planId, orderId }));
  return (
    <Box
      onBlur={(event) => {
        // Text is saved when its field is left, not when the focus moves within it.
        if (event.target instanceof HTMLInputElement) void commit();
      }}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (event.key !== "Enter" || isComposing(event.nativeEvent)) return;
        if (!(event.target instanceof HTMLInputElement)) return;
        void commit();
      }}
      // An added item's tax rate is a choice, saved as soon as it is made.
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement) void commit();
      }}
    >
      <DraftPreview form={form} planId={planId} original={order} />
      <OrderDetailFields
        form={form}
        planId={planId}
        autofill={autofill}
        orderId={orderId}
        onItemRemoved={() => void commit()}
      />
    </Box>
  );
}

/** 詳細を閉じたまま金額を編集中でも、確定前の増減を見せる。 */
function PendingOrderPreview({
  form,
  planId,
  orderId,
  open,
}: {
  form: OrderForm;
  planId: string;
  orderId: string;
  open: boolean;
}) {
  const order = useAtomValue(orderAtom({ planId, orderId }));
  const shops = useAtomValue(shopsAtom);
  const current = useFormInput(form);
  if (!order || open || inputKey(current) === inputKey(editInputOf(order, shops))) return null;
  return (
    <Box px="4" pb="3">
      <DraftPreview form={form} planId={planId} original={order} />
    </Box>
  );
}

export type OrderRowProps = {
  planId: string;
  orderId: string;
  /** Position among the counted orders, or `null` for a held order. */
  badge: number | null;
  index: number;
  /** How many orders the list has. */
  count: number;
  onDelete: (orderId: string) => void;
};

/**
 * One order in the desktop list. Its name and amount are edited on the row; its ⌄ opens it
 * downwards into its conditions, breakdown, 「複製」 and 「削除」. The handle moves the order by
 * dragging, or with the arrow keys while it has the focus.
 */
export function OrderRow(props: OrderRowProps) {
  const { planId, orderId } = props;
  const key = { planId, orderId };
  const order = useAtomValue(orderAtom(key));
  return order ? <LoadedRow {...props} order={order} /> : null;
}

function LoadedRow(props: OrderRowProps & { order: Order }) {
  const { planId, orderId, index, count, order } = props;
  const benefits = useAtomValue(
    selectAtom(calculatedPlanAtom(planId), calculatedBenefits, deepEqual),
  );
  // Stable selector identity is required by Jotai; this file opts out of React Compiler.
  const pointsSelector = useMemo(() => pointsForOrder(order, benefits), [order, benefits]);
  const points = useAtomValue(selectAtom(planResultAtom(planId), pointsSelector, deepEqual));
  const openSelector = useMemo(() => isOrderOpen(orderId), [orderId]);
  const open = useAtomValue(selectAtom(openOrderIdAtom, openSelector));
  const setOpenOrderId = useSetAtom(openOrderIdAtom);
  const toggleHold = useSetAtom(toggleHoldAtom);
  const copyOrder = useSetAtom(copyOrderAtom);
  const moveOrder = useSetAtom(moveOrderAtom);
  const save = useSaveOrderChange();
  const savedShopName = useAtomValue(selectAtom(shopAtom(order?.shopId ?? ""), selectShopName));
  const shopName = orderShopName(order, savedShopName);
  const { startDrag, focusAfterMoveRef, announce, handleHintId, holdHintId } = useListContext();
  const detailId = useId();
  const handleRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const itemRef = useRef<HTMLLIElement>(null);
  /** Set by Tab in the amount: the ⌄ it moves to opens the row. */
  const openOnToggleFocus = useRef(false);
  const { form, commit, latestCommit, autofill } = useOrderEditForm(planId, order);
  const enterUrl = useEnterUrl(form, autofill);

  // Moving an order can take its row out of the document for a moment, which drops the focus. Put
  // back in the commit that moves the row: an effect run after the paint would take back the focus
  // from wherever the user moved it in between.
  useLayoutEffect(() => {
    if (focusAfterMoveRef.current !== orderId) return;
    focusAfterMoveRef.current = null;
    handleRef.current?.focus();
  }, [index, orderId, focusAfterMoveRef]);

  const held = order.onHold;
  const simple = isSimpleOrder(order);

  const moveTo = (toIndex: number) => {
    focusAfterMoveRef.current = orderId;
    const moved = moveOrder({ planId, orderId, toIndex });
    save(moved);
    announce(`${shopName}の注文を${toIndex + 1}番目に移動しました`);
    return moved;
  };

  const moveBy = (step: number) => {
    setOpenOrderId(null);
    const toIndex = index + step;
    if (toIndex >= 0 && toIndex < count) void moveTo(toIndex);
  };
  const onHandleKeyDown = (event: KeyboardEvent<HTMLElement>) =>
    runKeyAction(event, { ArrowUp: () => moveBy(-1), ArrowDown: () => moveBy(1) });

  /** Tab from the amount: the row opens as the ⌄ gets the focus. */
  const openOnTab = () => {
    openOnToggleFocus.current = true;
    setTimeout(() => {
      openOnToggleFocus.current = false;
    });
  };

  /** A URL pasted into the name or the amount is looked up, with the row open to show it. */
  const pasteUrl = (url: string) => {
    enterUrl(url);
    setOpenOrderId(orderId);
  };

  const base = order.lineItems.reduce((sum, item) => sum + taxExcludedTarget(item), 0);
  const amount = order.lineItems.reduce((sum, item) => sum + taxIncludedTarget(item), 0);
  const title =
    orderTitle(order) ||
    (shopName === "ショップ未入力" ? `${monthDayWithWeekday(order.date)}の注文` : "");

  return (
    <List.Item
      ref={itemRef}
      data-order-id={orderId}
      // Held up while it is dragged.
      _grabbed={{ zIndex: "1", boxShadow: "md", transitionProperty: "none" }}
    >
      <InstantCommit form={form} commit={latestCommit} />
      <Box
        // Painted, so a dragged row covers the rows it passes.
        bg="bg.panel"
        display="grid"
        gridTemplateColumns={rowColumns}
        alignItems="center"
        gap={ROW_GAP}
        px="3"
        minH="16"
        css={rowToggleCss}
      >
        {/* Drawn as tall as its dots, but pressed in a 44px square that reaches past its column. */}
        <IconButton
          ref={handleRef}
          variant="ghost"
          size="lg"
          colorScheme="gray"
          w="6"
          minW="6"
          h="9"
          minH="9"
          px="0"
          justifySelf="center"
          position="relative"
          overflow="visible"
          zIndex="1"
          // From inside its 1px border: 10px and 4px past the 24px by 36px button make 44px.
          _before={{
            content: '""',
            position: "absolute",
            insetBlock: "-5px",
            insetInline: "-11px",
          }}
          cursor="grab"
          // A drag on the handle moves the row, not the page.
          touchAction="none"
          aria-label={`${shopName}の注文を並べ替え`}
          aria-describedby={handleHintId}
          onKeyDown={onHandleKeyDown}
          onPointerDown={(event) =>
            startDrag(event, {
              from: index,
              onStart: () => setOpenOrderId(null),
              onDrop: moveTo,
            })
          }
        >
          <GripVerticalIcon />
        </IconButton>
        <Switch
          size="sm"
          colorScheme="primary"
          boxSize="11"
          justifySelf="center"
          justifyContent="center"
          checked={!held}
          inputProps={{
            "aria-label": `${shopName}の注文を購入決定`,
            "aria-describedby": holdHintId,
          }}
          onChange={() => save(toggleHold({ planId, orderId }))}
        />
        <OrderBadge badge={props.badge} />
        {/* Each column in the same lanes: a small line, the main line, the campaigns' line. */}
        <Flex
          minW="0"
          alignSelf="stretch"
          direction="column"
          justify="center"
          gap="0.5"
          position="relative"
        >
          <Flex as="span" gap="2" h="4" lineHeight="16px" fontSize="xs" color="fg.muted">
            <Text as="span" lineClamp={1} wordBreak="break-all">
              {shopName}
            </Text>
            <Text as="span" flex="none" fontVariantNumeric="tabular-nums">
              {monthDayWithWeekday(order.date)}
            </Text>
            {simple ? null : (
              <Text as="span" flex="none" fontVariantNumeric="tabular-nums">
                {`商品 ${order.lineItems.length} 点`}
              </Text>
            )}
          </Flex>
          {simple ? (
            <InlineText
              form={form}
              path={NAME_PATH}
              commit={commit}
              label={`${shopName}の注文の商品名`}
              previewLabel={`${shopName}の注文の商品名 ${title}`}
              preview={title || "商品名"}
              textProps={{
                fontSize: "sm",
                fontWeight: "medium",
                _placeholder: { fontWeight: "normal", color: "fg.muted" },
                "data-placeholder": dataAttr(!title),
              }}
              inset={NAME_INSET}
              grow
              onPasteUrl={pasteUrl}
            />
          ) : (
            // Each item's name is edited on its own line below.
            <Text as="span" h="22px" lineHeight="22px" fontSize="sm" color="fg.muted" truncated>
              {order.lineItems.map((item) => item.name).join("・")}
            </Text>
          )}
          {/* Kept, one chip high, on rows without campaigns so every closed row is as tall. */}
          <Flex as="span" wrap="wrap" gap="1" minH="5.5">
            {points.campaigns.map((label) => (
              <CampaignChip key={label}>{label}</CampaignChip>
            ))}
          </Flex>
        </Flex>
        <Flex
          alignSelf="stretch"
          direction="column"
          justify="center"
          align="flex-end"
          gap="0.5"
          position="relative"
          minW="0"
          fontSize="sm"
          fontVariantNumeric="tabular-nums"
        >
          <Text as="span" h="4" lineHeight="16px" fontSize="2xs" color="fg.muted">
            {simple ? `税込 ${taxLabel(order.lineItems)}` : "合計"}
          </Text>
          {simple ? (
            <InlineText
              form={form}
              path={AMOUNT_PATH}
              commit={commit}
              label={`${shopName}の注文の金額`}
              previewLabel={`${shopName}の注文の金額 ${yen(amount)}`}
              preview={yen(amount)}
              inset={AMOUNT_INSET}
              align="end"
              inputMode="numeric"
              onPasteUrl={pasteUrl}
              onTab={openOnTab}
            />
          ) : (
            // The sum of the items, each edited on its own line below.
            <Text as="span" h="22px" lineHeight="22px">
              {yen(amount)}
            </Text>
          )}
          <Box h="5.5" />
        </Flex>
        <Flex
          alignSelf="stretch"
          direction="column"
          justify="center"
          align="flex-end"
          gap="0.5"
          fontVariantNumeric="tabular-nums"
        >
          {/* Both labels share one cell, so the column is as wide whichever one shows. */}
          <Box
            display="grid"
            justifyItems="end"
            h="4"
            lineHeight="16px"
            fontSize="2xs"
            color="fg.muted"
            data-held={dataAttr(held)}
          >
            <Text as="span" gridArea="1 / 1" css={{ "[data-held] &": { visibility: "hidden" } }}>
              {rateText(points.rate, false)}
            </Text>
            <Text
              as="span"
              gridArea="1 / 1"
              visibility="hidden"
              css={{ "[data-held] &": { visibility: "visible" } }}
              aria-hidden
            >
              保留中
            </Text>
          </Box>
          {/* Held or not, the same lines, so turning 購入決定 off leaves the row where it is. */}
          {held ? (
            <Text as="s" h="22px" lineHeight="22px" fontWeight="bold" color="fg.muted">
              <VisuallyHidden>保留中の見込み </VisuallyHidden>
              {pointsText(points.total)}
            </Text>
          ) : (
            <Text as="span" h="22px" lineHeight="22px" fontWeight="bold">
              {pointsText(points.total)}
            </Text>
          )}
          <Box h="5.5" />
        </Flex>
        <RowToggle
          buttonRef={toggleRef}
          open={open}
          label={`${shopName}の注文の詳細と編集`}
          controls={detailId}
          onToggle={() => setOpenOrderId(open ? null : orderId)}
          onFocus={() => {
            if (!openOnToggleFocus.current) return;
            openOnToggleFocus.current = false;
            if (!open) setOpenOrderId(orderId);
          }}
        />
      </Box>
      {simple ? null : (
        <ItemLines
          planId={planId}
          orderId={orderId}
          form={form}
          commit={commit}
          shopName={shopName}
          onPasteUrl={pasteUrl}
        />
      )}
      <PendingOrderPreview form={form} planId={planId} orderId={orderId} open={open} />
      {/* It slides open and shut, so a press shows which order the fields below belong to. */}
      {/* Once open, the window scrolls only if 「複製」 and 「削除」 are off it, as little as it can. */}
      <Collapse
        open={open}
        unmountOnExit
        // Clipped, not scrolled: a field focused while it slides open (Tab from the amount opens
        // it) would otherwise scroll the fields up inside it, and leave them there.
        style={{ overflow: "clip" }}
        id={detailId}
        onAnimationComplete={() => {
          if (open && itemRef.current) revealBottom(itemRef.current);
        }}
      >
        <Flex direction="column" gap="3.5" borderTopWidth="1px" pt="3.5" pb="4" px="4">
          <Flex direction="column" gap="2">
            <PointBreakdown totals={groupTotalsOf(points.rows)} legend="line" held={held} />
            <Text fontSize="xs" color="fg.muted" fontVariantNumeric="tabular-nums">
              {`税抜の基準額 ${yen(base)}`}
            </Text>
          </Flex>
          <OrderEditor
            planId={planId}
            orderId={orderId}
            form={form}
            autofill={autofill}
            commit={commit}
          />
          <Flex wrap="wrap" gap="2" justify="flex-end">
            <Button
              variant="outline"
              size="lg"
              minW={ACTION_BUTTON_WIDTH}
              onClick={() => save(copyOrder({ planId, orderId }))}
            >
              複製
            </Button>
            <Button
              variant="outline"
              size="lg"
              colorScheme="danger"
              minW={ACTION_BUTTON_WIDTH}
              onClick={() => props.onDelete(orderId)}
            >
              削除
            </Button>
          </Flex>
        </Flex>
      </Collapse>
    </List.Item>
  );
}

/** What an item's line says after its name: its quantity and its coupon, when it has them. */
function itemExtras(item: LineItem) {
  return [
    ...(item.quantity === 1 ? [] : [`× ${item.quantity}`]),
    ...(item.discount ? [`クーポン −${yen(item.discount)}`] : []),
  ].join("・");
}

/**
 * The lines under an order of more than a plain item, one 44px line per item, in the row's
 * columns. Its name and unit price are edited in place, as a plain order's are on its row; its
 * quantity and coupon show small after the name, and its points at the right.
 */
function ItemLines({
  planId,
  orderId,
  form,
  commit,
  shopName,
  onPasteUrl,
}: {
  planId: string;
  orderId: string;
  form: OrderForm;
  commit: () => Promise<CommitResult>;
  shopName: string;
  /** A URL pasted into the first item's name or unit price. */
  onPasteUrl: (url: string) => void;
}) {
  const order = useAtomValue(orderAtom({ planId, orderId }));
  const benefits = useAtomValue(
    selectAtom(calculatedPlanAtom(planId), calculatedBenefits, deepEqual),
  );
  // Stable selector identity is required by Jotai; this file opts out of React Compiler.
  const pointsSelector = useMemo(() => pointsForOrder(order, benefits), [order, benefits]);
  const { itemPoints } = useAtomValue(
    selectAtom(planResultAtom(planId), pointsSelector, deepEqual),
  );
  if (!order) return null;
  return (
    <Box
      borderTopWidth="1px"
      borderStyle="dashed"
      // A dashed line between the items' lines.
      _notFirstChild={{ borderTopWidth: "1px", borderStyle: "dashed" }}
    >
      {order.lineItems.map((item, index) => {
        const name = `${shopName}の注文の商品${index + 1}`;
        const extras = itemExtras(item);
        const pasteUrl = index === 0 ? onPasteUrl : undefined;
        return (
          <Box
            key={item.id}
            display="grid"
            gridTemplateColumns={rowColumns}
            alignItems="center"
            gap={ROW_GAP}
            px="3"
            h="11"
          >
            {/* An elbow in the number's column, from the order's row to the item. */}
            <Box
              aria-hidden
              gridColumn="3"
              justifySelf="end"
              w="2.5"
              h="22px"
              transform="translateY(-6px)"
              borderStartWidth="1px"
              borderBottomWidth="1px"
              borderColor="border.emphasized"
              roundedBottomStart="l2"
            />
            <Flex minW="0" align="center" gap="2" position="relative">
              <Box flex="1" minW="0">
                <InlineText
                  form={form}
                  path={["items", index, "name"]}
                  commit={commit}
                  label={`${name}の商品名`}
                  previewLabel={`${name}の商品名 ${item.name}`}
                  preview={item.name}
                  textProps={{ fontSize: "sm" }}
                  inset={NAME_INSET}
                  grow
                  onPasteUrl={pasteUrl}
                />
              </Box>
              {extras ? (
                <Text
                  as="span"
                  flex="none"
                  fontSize="2xs"
                  color="fg.muted"
                  fontVariantNumeric="tabular-nums"
                >
                  {extras}
                </Text>
              ) : null}
            </Flex>
            <Box position="relative" minW="0" fontSize="sm" fontVariantNumeric="tabular-nums">
              <InlineText
                form={form}
                path={["items", index, "unitPrice"]}
                commit={commit}
                label={`${name}の単価`}
                previewLabel={`${name}の単価 ${yen(item.unitPrice)}`}
                preview={yen(item.unitPrice)}
                inset={AMOUNT_INSET}
                align="end"
                inputMode="numeric"
                onPasteUrl={pasteUrl}
              />
            </Box>
            <Text
              as="span"
              justifySelf="end"
              fontSize="xs"
              color="fg.muted"
              fontVariantNumeric="tabular-nums"
            >
              {pointsText(itemPoints[item.id] ?? 0)}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

const selectShopName = (shop: Shop | undefined) => shop?.name;

const calculatedBenefits = (plan: Plan | undefined) => plan?.benefits ?? [];
const pointsForOrder =
  (order: Order | undefined, benefits: Benefit[]) => (result: CalculationResult | undefined) =>
    orderCardPoints(order, benefits, result);
const isOrderOpen = (orderId: string) => (openId: string | null) => openId === orderId;
