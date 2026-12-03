import { type Plan, PlanNameSchema } from "@workspaces/domain";
import { Card } from "@workspaces/ui";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { CommitField } from "#/routes/(plan)/-form/commit-field.tsx";
import { planAtom } from "#/state/derived.ts";
import { runSavePlanAtom } from "#/state/mutations.ts";
import { useSaveSettingsChange } from "./settings-shared.ts";

/** 「プランの名前」, first in the settings: saved as it is committed. */
export function PlanNameSettings({ planId }: { planId: string }) {
  const name = useAtomValue(selectAtom(planAtom(planId), planName));
  const savePlan = useSetAtom(runSavePlanAtom);
  const save = useSaveSettingsChange(planId);
  if (name === undefined) return null;
  const rename = (renamed: string) => {
    const saving = savePlan({
      planId,
      change: (current) => {
        if (!current) throw new Error(`plan ${planId} does not exist`);
        return { ...current, name: renamed };
      },
    });
    save(saving);
    return saving;
  };
  return (
    <Card.Root as="section" aria-label="プランの名前">
      <Card.Body alignItems="stretch">
        <CommitField
          key={name}
          label="プランの名前"
          initial={name}
          schema={PlanNameSchema}
          onCommit={rename}
        />
      </Card.Body>
    </Card.Root>
  );
}

const planName = (plan: Plan | undefined) => plan?.name;
