import { queryClientAtom } from "jotai-tanstack-query";
import { queryKeys } from "#/state/queries.ts";
import {
  channels,
  lostSpuPurchases,
  type Plan,
  type Shop,
  planAccountId,
  spuPurchaseRules,
  standardSpu,
  toggleSpu,
  withEffectiveAccount,
} from "@workspaces/domain";
import { Button, Flex, Text, useNotice } from "@workspaces/ui";
import { useSetAtom, useStore } from "jotai";
import { grouped } from "#/ui/format.ts";

import * as derived from "#/state/derived.ts";
import * as mutations from "#/state/mutations.ts";
import type { SavedPlans } from "#/state/mutations.ts";
import * as queries from "#/state/query-atoms.ts";
import { monthText } from "#/routes/(plan)/-warnings.tsx";

/**
 * Tells the user when a change to the orders (holding, deleting or editing one) leaves an SPU
 * that orders turn on (楽天ブックス、楽天Kobo) without an order of the plan's account and month that
 * meets it. The SPU stays on, since it may be met outside this app; the notice offers to turn it
 * off for the month.
 */
export function useSpuLossNotice(planId: string) {
  const store = useStore();
  const notice = useNotice({ status: "warning", duration: 10000, closeStrategy: "button" });
  const saveMonth = useSetAtom(mutations.runSaveSpuMonth);
  return async function checkSpuLoss(change: () => Promise<SavedPlans>): Promise<void> {
    const settings = store.get(derived.accountSettings);
    const beforeShops = store.get(queries.shops);
    const { before, after } = await change();
    const plan = before.find((candidate) => candidate.id === planId);
    const accountId = plan ? planAccountId(withEffectiveAccount(plan, settings)) : undefined;
    const shops = store.get(queryClientAtom).getQueryData<Shop[]>(queryKeys.shops) ?? beforeShops;
    const months = store.get(queries.spuMonths);
    if (accountId === undefined) return;
    const effective = (list: Plan[]) => list.map((other) => withEffectiveAccount(other, settings));
    const lost = lostSpuPurchases({
      before: effective(before),
      after: effective(after),
      shops,
      beforeShops,
      months,
    });
    for (const { month, benefitId } of lost.filter((one) => one.accountId === accountId)) {
      const rule = spuPurchaseRules.find((candidate) => candidate.benefitId === benefitId);
      const benefit = standardSpu.find((candidate) => candidate.id === benefitId);
      if (!rule || !benefit) continue;
      const id = `spu-lost-${month}-${benefitId}`;
      const amount = grouped(rule.minOrderAmount);
      notice({
        id,
        title: `${monthText(month)}の SPU の${benefit.label}の対象外になるかもしれません`,
        description: (
          <Flex direction="column" gap="2" alignItems="flex-start">
            <Text>
              {channels[rule.channel].label}で {amount}
              円以上の注文がなくなりました。アプリの外で達成していなければ OFF にしてください。
            </Text>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                notice.close(id);
                void saveMonth({
                  accountId,
                  month,
                  change: (ids) => (ids.has(benefitId) ? toggleSpu(ids, benefitId) : [...ids]),
                }).catch(() => notice({ status: "error", title: "変更を保存できませんでした。" }));
              }}
            >
              {benefit.label}を OFF にする
            </Button>
          </Flex>
        ),
      });
    }
  };
}
