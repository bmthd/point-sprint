import { type CapLine, type ShopAroundOutlook, capLines } from "@workspaces/domain";
import { Box, Card, Flex, List, Text, dataAttr } from "@workspaces/ui";
import { useAtomValue } from "jotai";
import { calculatedPlanAtom, planAtom, planResultAtom } from "#/state/derived.ts";
import { grouped, rateText, yen } from "#/ui/format.ts";
import { countedAmount, effectiveRate } from "#/routes/(plan)/-plan-home/summary-card.tsx";
import { type NextMove, nextMove, shopsToTop } from "./next-move.ts";

const SHOP_STEPS = 10;

const Label = (props: { children: string }) => (
  <Text as="span" fontSize="xs" color="primary.contrast/80" {...props} />
);

/** One dot per shop: filled once bought from, outlined for the next one, the groove for the rest. */
function ShopDots({ count }: { count: number }) {
  return (
    <List.Root role="img" aria-label={`${SHOP_STEPS}店舗中${count}店舗`} display="flex" gap="1.5">
      {Array.from({ length: SHOP_STEPS }, (_, index) => (
        <List.Item
          key={index}
          aria-hidden="true"
          data-complete={dataAttr(index < count)}
          data-next={dataAttr(index === count)}
          boxSize="3"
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
    <Flex justify="space-between" fontSize="sm" fontVariantNumeric="tabular-nums">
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

/**
 * How full the shop-around's cap is, as the plan's 「上限までの残り」 shows it: what other plans
 * used, then what this plan used, out of the cap.
 */
function CapBar({ line }: { line: CapLine }) {
  const width = (points: number) =>
    `${line.cap === 0 ? 0 : Math.min(100, (points / line.cap) * 100)}%`;
  return (
    <Flex direction="column" gap="1">
      <Flex justify="space-between" fontSize="sm" fontVariantNumeric="tabular-nums">
        <Label>{`${line.benefit.label}の上限まで`}</Label>
        <span>
          あと<Text as="b">{grouped(line.remaining)}P</Text>
        </span>
      </Flex>
      <Flex
        role="img"
        aria-label={`ほかのプラン ${grouped(line.usedElsewhere)}P・このプラン ${grouped(line.usedHere)}P・上限 ${grouped(line.cap)}P`}
        h="2"
        rounded="full"
        overflow="hidden"
        bg="blackAlpha.400"
      >
        <Box w={width(line.usedElsewhere)} bg="primary.contrast/50" />
        <Box w={width(line.usedHere)} bg="primary.contrast" />
      </Flex>
      <Text fontSize="xs" color="primary.contrast/80" fontVariantNumeric="tabular-nums">
        {grouped(line.usedElsewhere + line.usedHere)} / {grouped(line.cap)}P
      </Text>
    </Flex>
  );
}

function NextMoveText({ move }: { move: NextMove | null }) {
  if (!move) {
    return (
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
 * The board's conclusion: the points and the rate, the shops, the shop-around's cap and one next
 * move. Everything is read from the plan's calculation, so it follows each change at once.
 */
export function ConclusionCard({ planId }: { planId: string }) {
  const plan = useAtomValue(planAtom(planId));
  const calculated = useAtomValue(calculatedPlanAtom(planId));
  const result = useAtomValue(planResultAtom(planId));
  if (!plan || !result) return null;
  const outlook = result.shopAroundOutlook;
  const capLine =
    outlook && calculated
      ? capLines(calculated, result).find((line) => line.benefit.id === outlook.benefitId)
      : undefined;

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
            <Text fontSize="2xl" fontWeight="bold" fontVariantNumeric="tabular-nums">
              {effectiveRate(result.total, countedAmount(plan))}
              <Text as="span" fontSize="sm">
                %
              </Text>
            </Text>
          </Box>
        </Flex>

        {outlook ? (
          <Flex direction="column" gap="sm">
            <ShopDots count={Math.min(outlook.shopCount, SHOP_STEPS)} />
            <ShopsLeft outlook={outlook} />
          </Flex>
        ) : null}

        {capLine ? <CapBar line={capLine} /> : null}

        <Box as="section" aria-label="次の一手" bg="blackAlpha.400" rounded="md" px="3" py="2">
          <Label>次の一手</Label>
          <NextMoveText move={nextMove(outlook)} />
        </Box>
      </Card.Body>
    </Card.Root>
  );
}
