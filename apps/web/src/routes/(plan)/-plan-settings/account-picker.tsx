import { useSpuLossNotice } from "#/routes/(plan)/-spu-loss-notice.tsx";
import { DEFAULT_ACCOUNT_ID, type Plan, accountIdOf } from "@workspaces/domain";
import { Card, Field, NativeSelect, Text } from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";

import { accountSettingsAtom, planAtom } from "#/state/derived.ts";
import { runSavePlanAtom } from "#/state/mutations.ts";
import { useSaveSettingsChange } from "./settings-shared.ts";

/** The plan with `accountId` as its account; the default account is left out, as on a new plan. */
const withAccount = (plan: Plan, accountId: string): Plan => {
  const { accountId: _, ...rest } = plan;
  return accountId === DEFAULT_ACCOUNT_ID ? rest : { ...rest, accountId };
};

/** The account the plan is bought with. Shown only once the user tells accounts apart. */
export function AccountPicker({ planId }: { planId: string }) {
  const plan = useAtomValue(planAtom(planId));
  const settings = useAtomValue(accountSettingsAtom);
  const savePlan = useSetAtom(runSavePlanAtom);
  const checkSpuLoss = useSpuLossNotice(planId);
  const save = useSaveSettingsChange(planId);
  if (!plan || !settings.enabled) return null;
  return (
    <Card.Root as="section" aria-label="アカウント">
      <Card.Body alignItems="stretch">
        <Field.Root label="購入するアカウント">
          <NativeSelect.Root
            value={accountIdOf(plan, settings)}
            onChange={(event) => {
              const accountId = event.currentTarget.value;
              save(
                checkSpuLoss(() =>
                  savePlan({
                    planId: plan.id,
                    change: (current) => {
                      if (!current) throw new Error(`plan ${plan.id} does not exist`);
                      return withAccount(current, accountId);
                    },
                  }),
                ),
              );
            }}
          >
            {settings.accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </NativeSelect.Root>
        </Field.Root>
        <Text fontSize="xs" color="fg.muted">
          キャンペーンの上限は、同じアカウントのプランの間で分け合います。
        </Text>
      </Card.Body>
    </Card.Root>
  );
}
