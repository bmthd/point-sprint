import * as domain from "@workspaces/domain";
import { replaceEqualDeep } from "@tanstack/query-core";
import { type Atom, atom } from "jotai";
import { type AtomFamily, atomFamily } from "jotai-family";
import { selectAtom } from "jotai/utils";
import * as queries from "./query-atoms.ts";

/**
 * `source`, reusing the parts of its previous value that are equal to the new one. Atoms that read
 * a part of it then change only when that part does, comparing it by reference.
 */
export function sharedAtom<T>(source: Atom<T>) {
  return selectAtom(source, (next: T, previous?: T) => replaceEqualDeep(previous, next));
}

const planAtomRemovers: ((plan: domain.Plan) => void)[] = [];

/**
 * Registers a family whose atoms belong to one plan: `ofPlan` tells whether the atom of `param`
 * does. Deleting the plan removes those atoms (`removePlanAtoms`).
 */
export function removedWithPlan<Param, AtomType>(
  family: AtomFamily<Param, AtomType>,
  ofPlan: (param: Param, plan: domain.Plan) => boolean,
) {
  planAtomRemovers.push((plan) => {
    for (const param of family.getParams()) if (ofPlan(param, plan)) family.remove(param);
  });
  return family;
}

/** Removes the atoms of the plan from the families registered with `removedWithPlan`. */
export function removePlanAtoms(plan: domain.Plan) {
  for (const remove of planAtomRemovers) remove(plan);
}

/** Whether a family keyed by plan id has the plan's atom. */
export function isPlanId(id: string, plan: domain.Plan) {
  return id === plan.id;
}

/** Whether a family keyed by a plan id among others has the plan's atom. */
export function hasPlanId({ planId }: { planId: string }, plan: domain.Plan) {
  return planId === plan.id;
}

/**
 * Whether the user tells accounts apart, and the accounts. Only the parts of the profile the
 * accounts are made of, so saving the profile without changing them does not recalculate every
 * plan.
 */
export const accountSettings = selectAtom(
  queries.profile,
  domain.accountSettingsOf,
  domain.deepEqual,
);

/**
 * Turns plans into the plans as they are calculated, for calculating plans with a change not
 * saved yet. Apply it after the change, so an order of a month the plan did not have gets its SPU.
 * `shops` defaults to the saved shops; pass the shops with the change when it adds or edits one.
 */
export const asCalculated = atom((get) => {
  const settings = get(accountSettings);
  const months = get(queries.spuMonths);
  const savedShops = get(queries.shops);
  return (plans: domain.Plan[], shops: domain.Shop[] = savedShops) =>
    plans.map((plan) => domain.calculatedPlan(plan, settings, months, shops));
});

/**
 * Every plan as it is calculated. A plan, or a part of one, equal to the one calculated before is
 * that same object.
 */
export const calculatedPlans = sharedAtom(atom((get) => get(asCalculated)(get(queries.plans))));

/**
 * Every plan at once, because caps can be shared between plans of the same account. Like the
 * calculated plans, a result or a part of one equal to the one before is that same object.
 */
export const calculation = selectAtom(
  atom((get) => domain.calculateAll(get(calculatedPlans), get(queries.shops))),
  (next, previous?: Map<string, domain.CalculationResult>) =>
    new Map([...next].map(([id, result]) => [id, replaceEqualDeep(previous?.get(id), result)])),
);

export const plan = removedWithPlan(
  atomFamily((id: string) =>
    selectAtom(queries.plans, (plans) => plans.find((plan) => plan.id === id)),
  ),
  isPlanId,
);

/** The plan as it is calculated, with the SPU among its benefits. */
export const calculatedPlan = removedWithPlan(
  atomFamily((id: string) =>
    selectAtom(calculatedPlans, (plans) => plans.find((plan) => plan.id === id)),
  ),
  isPlanId,
);

type OrderKey = { planId: string; orderId: string };
const sameOrderKey = (a: OrderKey, b: OrderKey) => a.planId === b.planId && a.orderId === b.orderId;

export const order = removedWithPlan(
  atomFamily(
    ({ planId, orderId }: OrderKey) =>
      selectAtom(plan(planId), (plan) => plan?.orders.find((order) => order.id === orderId)),
    sameOrderKey,
  ),
  hasPlanId,
);

export const planResult = removedWithPlan(
  atomFamily((id: string) => selectAtom(calculation, (results) => results.get(id))),
  isPlanId,
);

/** The breakdown rows of one order's line items and their sum. */
export const orderPoints = removedWithPlan(
  atomFamily(
    ({ planId, orderId }: OrderKey) =>
      sharedAtom(
        atom((get) => {
          const savedOrder = get(order({ planId, orderId }));
          return domain.orderPoints(savedOrder, get(planResult(planId))?.breakdown ?? []);
        }),
      ),
    sameOrderKey,
  ),
  hasPlanId,
);

type OneMoreShopKey = { planId: string; today: string | undefined };

/**
 * What one more shop of a 1000円ポッキリ adds to the plan, when it is 1,000P or more: otherwise
 * `null`. Recalculated only when the plans, shops or day change.
 */
export const bigOneMoreShopGain = removedWithPlan(
  atomFamily(
    ({ planId, today }: OneMoreShopKey) =>
      atom((get) =>
        domain.bigOneMoreShopGain(
          domain.oneMoreShopGain({
            plans: get(calculatedPlans),
            shops: get(queries.shops),
            results: get(calculation),
            planId,
            today,
          }),
        ),
      ),
    (a, b) => a.planId === b.planId && a.today === b.today,
  ),
  hasPlanId,
);

export const shop = atomFamily((id: string) =>
  selectAtom(queries.shops, (shops) => shops.find((shop) => shop.id === id)),
);

export const account = atomFamily((id: string) =>
  selectAtom(
    accountSettings,
    (settings) => settings.accounts.find((account) => account.id === id),
    domain.deepEqual,
  ),
);
