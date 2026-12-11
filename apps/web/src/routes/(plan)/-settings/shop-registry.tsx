import { type Shop, channels, deepEqual, ShopNameSchema } from "@workspaces/domain";
import { selectAtom } from "jotai/utils";
import * as queries from "#/state/query-atoms.ts";

import { Card, Flex, Heading, List, Switch, Text } from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";
import { CommitField } from "#/routes/(plan)/-form/commit-field.tsx";

import * as mutations from "#/state/mutations.ts";
import * as derived from "#/state/derived.ts";
import { withTag } from "#/routes/(plan)/-order-fields.tsx";

const is39 = (shop: Shop) => shop.tags.includes("39shop");

function ShopRow({ shopId, onFailed }: { shopId: string; onFailed: (failed: boolean) => void }) {
  const shop = useAtomValue(derived.shop(shopId));
  const saveShop = useSetAtom(mutations.runSaveShop);
  const save = (change: (shop: Shop) => Shop) => {
    onFailed(false);
    const saving = saveShop(mutations.changeShop(shopId, change));
    saving.catch(() => onFailed(true));
    return saving;
  };
  if (!shop) return null;
  return (
    <List.Item
      display="flex"
      flexDirection="column"
      gap="1"
      py="2.5"
      borderTopWidth="1px"
      borderColor="border"
      _first={{ borderTopWidth: "0" }}
    >
      <CommitField
        key={shop.name}
        label={`${shop.name}の名前`}
        hideLabel
        initial={shop.name}
        schema={ShopNameSchema}
        onCommit={(name) => save((current) => ({ ...current, name }))}
      />
      <Flex align="center" justify="space-between" gap="3">
        <Text fontSize="xs" color="fg.muted" minW="0" overflowWrap="anywhere">
          購入先 {channels[shop.channel].label}
          <br />
          ショップコード {shop.shopCode ?? "なし"}
        </Text>
        <Switch
          colorScheme="primary"
          reverse
          flex="none"
          inputProps={{ "aria-label": `${shop.name} 39ショップ` }}
          checked={is39(shop)}
          onChange={(event) => {
            const on = event.currentTarget.checked;
            void save((current) => ({ ...current, tags: withTag(current.tags, "39shop", on) }));
          }}
        >
          39ショップ
        </Switch>
      </Flex>
    </List.Item>
  );
}

/** The shop registry: every shop with its channel and shop code, and its name and 39ショップ mark editable. */
export function ShopRegistry({ onFailed }: { onFailed: (failed: boolean) => void }) {
  const shopIds = useAtomValue(selectAtom(queries.shops, sortedShopIds, deepEqual));
  return (
    <Card.Root as="section" aria-labelledby="shop-registry-title">
      <Card.Body alignItems="stretch">
        <Heading as="h2" id="shop-registry-title" fontSize="md">
          ショップ台帳
        </Heading>
        <Text fontSize="xs" color="fg.muted">
          注文で入力したショップがここに並びます。名前と39ショップかどうかを直せます。
        </Text>
        {shopIds.length > 0 ? (
          <List.Root aria-label="ショップ台帳" gap="0">
            {shopIds.map((shopId) => (
              <ShopRow key={shopId} shopId={shopId} onFailed={onFailed} />
            ))}
          </List.Root>
        ) : (
          <Text fontSize="sm" color="fg.muted">
            まだショップがありません。
          </Text>
        )}
      </Card.Body>
    </Card.Root>
  );
}

const sortedShopIds = (shops: Shop[]) =>
  [...shops].sort((a, b) => a.name.localeCompare(b.name, "ja")).map(({ id }) => id);
