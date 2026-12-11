import { type Plan, PlanNameSchema } from "@workspaces/domain";
import { useAtomValue, useSetAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { CommitField } from "#/routes/(plan)/-form/commit-field.tsx";
import * as derived from "#/state/derived.ts";
import * as mutations from "#/state/mutations.ts";
import { useSaveSettingsChange } from "./settings-shared.ts";

/** 「プランの名前」, at the top of the card where the plan's event is changed. Saved as it is committed. */
export function PlanNameField({ planId }: { planId: string }) {
  const name = useAtomValue(selectAtom(derived.plan(planId), planName));
  const savePlan = useSetAtom(mutations.runSavePlan);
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
    <CommitField
      key={name}
      label="プランの名前"
      initial={name}
      schema={PlanNameSchema}
      onCommit={rename}
    />
  );
}

const planName = (plan: Plan | undefined) => plan?.name;
