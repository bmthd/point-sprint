import type { CapLine, ShopAroundOutlook } from "@workspaces/domain";
import { Badge, Box, Card, Flex, List, Text, dataAttr } from "@workspaces/ui";
import { useAtomValue } from "jotai";
import { calculatedPlanAtom, planAtom, planResultAtom } from "#/state/derived.ts";
import { grouped, rateText, yen } from "#/ui/format.ts";
import { countedAmount, effectiveRate } from "#/routes/(plan)/-plan-home/summary-card.tsx";
import { type Approach, capApproach, shopApproach } from "./approach.ts";
import { shopAroundCapLine } from "./figures.ts";
import { type NextMove, nextMove, shopsToTop } from "./next-move.ts";

const SHOP_STEPS = 10;

const Label = (props: { children: string }) => (
  <Text as="span" fontSize="xs" color="primary.contrast/80" {...props} />
);

/** A badge's entrance, once: it grows in from a little smaller. Not with reduced motion. */
const popIn = {
  animationDuration: "slow",
  animationTimingFunction: "ease-out",
  animationFillMode: "both",
  _keyframes: { from: { opacity: 0, scale: "0.8" }, to: { opacity: 1, scale: "1" } },
  _mediaReduceMotion: { animation: "none" },
} as const;

/** The next shop's dot breathes a few times while the top tier is near. Not with reduced motion. */
const breathe = {
  animationDuration: "slowest",
  animationTimingFunction: "ease-in-out",
  animationIterationCount: "6",
  animationDirection: "alternate",
  _keyframes: { from: { opacity: 1 }, to: { opacity: 0.4 } },
  _mediaReduceMotion: { animation: "none" },
} as const;

/**
 * 「上限まであと少し」 or 「上限に到達」 once a limit is near or reached, in the words, so it is not
 * told by the look alone. Nothing while it is far.
 */
function ApproachBadge({ approach }: { approach: Approach }) {
  if (approach === "far") return null;
  return (
    <Badge
      // Keyed, so reaching the limit plays the entrance again.
      key={approach}
      variant="solid"
      colorScheme="mono"
      fullRounded
      flex="none"
      fontWeight="bold"
      css={popIn}
    >
      {approach === "reached" ? "上限に到達" : "上限まであと少し"}
    </Badge>
  );
}

/** One dot per shop: filled once bought from, outlined for the next one, the groove for the rest. */
function ShopDots({ count, approach }: { count: number; approach: Approach }) {
  return (
    <List.Root
      role="img"
      aria-label={`${SHOP_STEPS}店舗中${count}店舗`}
      data-near={dataAttr(approach === "near")}
      data-complete={dataAttr(approach === "reached")}
      display="flex"
      gap="1.5"
      css={{ "&[data-near] > [data-next]": breathe }}
    >
      {Array.from({ length: SHOP_STEPS }, (_, index) => (
        <List.Item
          key={index}
          aria-hidden="true"
          data-complete={dataAttr(index < count)}
          data-next={dataAttr(index === count)}
          boxSize="3"
          flex="none"
          rounded="full"
          bg="blackAlpha.400"
          _complete={{ bg: "primary.contrast" }}
          css={{
            "&[data-next]": {
              bg: "transparent",
              borderWidth: "2px",
              borderColor: "primary.contrast",
            },
          }}
        />
      ))}
    </List.Root>
  );
}

/** 「あと N 店舗で +M倍」, or that the top tier is reached. */
function ShopsLeft({ outlook }: { outlook: ShopAroundOutlook }) {
  const left = shopsToTop(outlook);
  const top = outlook.rows.at(-1);
  return (
    <Flex
      justify="space-between"
      wrap="wrap"
      columnGap="sm"
      fontSize="sm"
      fontVariantNumeric="tabular-nums"
    >
      <span>
        <Text as="b">{outlook.shopCount}</Text>店舗を買い回り中
      </span>
      <span>
        {left > 0 && top ? (
          <>
            あと<Text as="b">{left}</Text>店舗で{rateText(top.rate)}
          </>
        ) : (
          <>マラソン {rateText(outlook.currentRate)}（上限の倍率）</>
        )}
      </span>
    </Flex>
  );
}

/** The shops bought from, and how many are left to the shop-around's top tier. */
function Shops({ outlook }: { outlook: ShopAroundOutlook }) {
  const approach = shopApproach(outlook);
  return (
    <Flex as="section" aria-label="店舗数" direction="column" gap="sm">
      <Flex align="center" justify="space-between" gap="sm" minH="6">
        <ShopDots count={Math.min(outlook.shopCount, SHOP_STEPS)} approach={approach} />
        <ApproachBadge approach={approach} />
      </Flex>
      <ShopsLeft outlook={outlook} />
    </Flex>
  );
}

/**
 * How full the shop-around's cap is, as the plan's 「上限までの残り」 shows it: what other plans
 * used, then what this plan used, out of the cap. Nearly full, the bar thickens and the points
 * left grow; full, the badge says so in place of the points left.
 */
function CapBar({ line }: { line: CapLine }) {
  const approach = capApproach(line);
  const width = (points: number) =>
    `${line.cap === 0 ? 0 : Math.min(100, (points / line.cap) * 100)}%`;
  return (
    <Flex
      as="section"
      aria-label={`${line.benefit.label}の上限`}
      data-near={dataAttr(approach === "near")}
      data-complete={dataAttr(approach === "reached")}
      direction="column"
      gap="xs"
      fontVariantNumeric="tabular-nums"
    >
      <Flex align="center" justify="space-between" gap="sm" minH="6">
        <Label>{`${line.benefit.label}の上限まで`}</Label>
        <ApproachBadge approach={approach} />
      </Flex>
      <Flex
        role="img"
        aria-label={`ほかのプラン ${grouped(line.usedElsewhere)}P・このプラン ${grouped(line.usedHere)}P・上限 ${grouped(line.cap)}P`}
        h="2"
        rounded="full"
        overflow="hidden"
        bg="blackAlpha.400"
        transitionProperty="height"
        transitionDuration="moderate"
        transitionTimingFunction="ease-out"
        css={{ "[data-near] > &, [data-complete] > &": { h: "3" } }}
      >
        <Box w={width(line.usedElsewhere)} bg="primary.contrast/50" />
        <Box w={width(line.usedHere)} bg="primary.contrast" />
      </Flex>
      <Flex align="baseline" justify="space-between" gap="sm" wrap="wrap">
        <Text as="span" fontSize="xs" color="primary.contrast/80">
          {grouped(line.usedElsewhere + line.usedHere)} / {grouped(line.cap)}P
        </Text>
        {approach === "reached" ? null : (
          <Text
            as="span"
            data-near={dataAttr(approach === "near")}
            fontSize="sm"
            css={{ "&[data-near]": { fontSize: "lg", lineHeight: "1.2" } }}
          >
            あと<Text as="b">{grouped(line.remaining)}P</Text>
          </Text>
        )}
      </Flex>
    </Flex>
  );
}

function NextMoveText({ move, capFilled }: { move: NextMove | null; capFilled: boolean }) {
  if (!move) {
    return capFilled ? (
      <Text fontSize="sm" fontWeight="bold">
        買い回りの特典は上限に届きました
      </Text>
    ) : (
      <Text fontSize="sm" color="primary.contrast/80">
        いまの注文から出せる次の一手はありません
      </Text>
    );
  }
  return move.kind === "one-more-shop" ? (
    <Text fontSize="sm">
      あと1店舗で全商品{" "}
      <Text as="b" fontVariantNumeric="tabular-nums">
        {rateText(move.rateDelta)}
      </Text>
      （約{" "}
      <Text as="b" fontVariantNumeric="tabular-nums">
        +{grouped(move.pointsGain)}P
      </Text>
      ）
    </Text>
  ) : (
    <Text fontSize="sm">
      買い回りの特典が上限に届くまで、あと約{" "}
      <Text as="b" fontVariantNumeric="tabular-nums">
        {yen(move.amount)}
      </Text>
      （税込）
    </Text>
  );
}

/**
 * The board's conclusion: the points and the rate, the shops, the shop-around's cap, one next
 * move and the amount. Everything is read from the plan's calculation, so it follows each change at once.
 */
export function ConclusionCard({ planId }: { planId: string }) {
  const plan = useAtomValue(planAtom(planId));
  const calculated = useAtomValue(calculatedPlanAtom(planId));
  const result = useAtomValue(planResultAtom(planId));
  if (!plan || !result) return null;
  const outlook = result.shopAroundOutlook;
  const capLine = shopAroundCapLine(calculated, result);
  const amount = countedAmount(plan);

  return (
    <Card.Root as="section" aria-label="結論" variant="solid" colorScheme="primary" rounded="l4">
      <Card.Body alignItems="stretch" gap="md">
        {/* Read again as a whole when a change moves the figures. */}
        <Flex role="status" align="flex-end" justify="space-between">
          <Box>
            <Label>獲得予定</Label>
            <Text
              fontSize="40px"
              fontWeight="bold"
              lineHeight="1.1"
              fontVariantNumeric="tabular-nums"
            >
              {grouped(result.total)}
              <Text as="span" fontSize="lg" fontWeight="medium" ms="1">
                P
              </Text>
            </Text>
          </Box>
          <Box textAlign="end">
            <Label>実質還元率</Label>
            <Text
              fontSize="2xl"
              fontWeight="bold"
              lineHeight="1.25"
              fontVariantNumeric="tabular-nums"
            >
              {effectiveRate(result.total, amount)}
              <Text as="span" fontSize="sm">
                %
              </Text>
            </Text>
          </Box>
        </Flex>

        {outlook ? <Shops outlook={outlook} /> : null}

        {capLine ? <CapBar line={capLine} /> : null}

        <Box as="section" aria-label="次の一手" bg="blackAlpha.400" rounded="md" px="3" py="2">
          <Label>次の一手</Label>
          <NextMoveText
            move={nextMove(outlook)}
            capFilled={capLine !== undefined && capApproach(capLine) === "reached"}
          />
        </Box>

        <Flex
          justify="space-between"
          borderTopWidth="1px"
          borderColor="blackAlpha.400"
          pt="sm"
          fontSize="sm"
          fontVariantNumeric="tabular-nums"
        >
          <Text as="span" color="primary.contrast/80">
            合計金額
          </Text>
          <span>{yen(amount)}</span>
        </Flex>
      </Card.Body>
    </Card.Root>
  );
}
