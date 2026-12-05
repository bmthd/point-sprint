import {
  addBenefit,
  addOrder,
  attachToEvent,
  carryOverToEvent,
  type Benefit,
  clearOrders,
  copyOrder,
  enableSpu,
  moveOrder,
  newlyAchievedSpu,
  type OfficialEvent,
  type Order,
  type Plan,
  removeBenefit,
  removeOrder,
  type SpuAchievement,
  toggleBenefit,
  toggleHold,
  togglePlanHold,
  updateBenefit,
  updateOrder,
  newId,
  withEffectiveAccount,
} from "@workspaces/domain";
import { atom, type Getter } from "jotai";

import { accountSettingsAtom } from "./derived.ts";
import { type SavedPlans, type ShopChange, savePlanAtom, saveSpuMonthAtom } from "./mutations.ts";
import { shopsAtom } from "./query-atoms.ts";

/**
 * New ids that come out the same each time the returned function is called again, so a change
 * applied to the cache and then to the repository creates the same ids in both.
 */
function repeatableIds() {
  const ids: string[] = [];
  return () => {
    let index = 0;
    return () => {
      const id = ids[index] ?? newId();
      ids[index++] = id;
      return id;
    };
  };
}

/**
 * A write-only atom that saves a change through `savePlanAtom`. `toChange` turns the arguments into
 * the change once per operation; the change is then applied to the plan as it is when the mutation
 * runs, not when the atom is set. Operations set one after another therefore compose: each sees the
 * ones before it, and one that fails is left out of the later ones' saves.
 *
 * `shop` is saved along with the plan, in the same write (`PlanChange`).
 *
 * A change whose orders newly achieve an SPU (楽天ブックス、楽天Kobo) for the plan's account and
 * the order's month also turns that SPU on for the month, once the plan is saved. Whether it does
 * is judged on the plans as saved, so an earlier operation that failed counts for nothing.
 */
function planOperationAtom<TArgs>(toChange: (args: TArgs) => (plan: Plan) => Plan) {
  return atom(
    null,
    async (get, _set, { planId, shop, ...args }: { planId: string; shop?: ShopChange } & TArgs) => {
      const change = toChange(args as unknown as TArgs);
      const saved = await get(savePlanAtom).mutateAsync({
        planId,
        change: (plan) => {
          if (!plan) throw new Error(`plan ${planId} does not exist`);
          return change(plan);
        },
        shop,
      });
      const saveMonth = get(saveSpuMonthAtom).mutateAsync;
      await Promise.all(
        newlyAchieved(get, saved).map(({ accountId, month, benefitId }) =>
          saveMonth({ accountId, month, change: (ids) => enableSpu(ids, [benefitId]) }),
        ),
      );
      return saved;
    },
  );
}

/** The SPU that the saved change newly achieves. */
function newlyAchieved(get: Getter, { before, after }: SavedPlans): SpuAchievement[] {
  const settings = get(accountSettingsAtom);
  const effective = (plans: Plan[]) => plans.map((plan) => withEffectiveAccount(plan, settings));
  return newlyAchievedSpu(effective(before), effective(after), get(shopsAtom));
}

export const addOrderAtom = planOperationAtom(
  ({ order }: { order: Order }) =>
    (plan) =>
      addOrder(plan, order),
);
export const updateOrderAtom = planOperationAtom(
  ({ order }: { order: Order }) =>
    (plan) =>
      updateOrder(plan, order),
);
/**
 * Saves the order a form describes with the shop it names, in one write: adds it, or replaces the
 * saved order of the same id. A failed save leaves neither the order nor a new shop behind.
 */
export const saveOrderDraftAtom = atom(
  null,
  (
    get,
    set,
    {
      planId,
      draft,
      isNew,
    }: {
      planId: string;
      draft: { order: Order; shopChange: ShopChange | undefined };
      isNew: boolean;
    },
  ) => {
    const selected = get(shopsAtom).find((shop) => shop.id === draft.order.shopId);
    // A selected shop may only exist in another save's optimistic cache. Keep it as a
    // fallback, while applying changes to the latest stored shop whenever it exists.
    const shop = selected
      ? {
          shopId: selected.id,
          onlyIfMissing: !draft.shopChange,
          change: (stored: typeof selected | undefined) =>
            draft.shopChange ? draft.shopChange.change(stored ?? selected) : (stored ?? selected),
        }
      : draft.shopChange;
    return set(isNew ? addOrderAtom : updateOrderAtom, {
      planId,
      order: draft.order,
      shop,
    });
  },
);
export const removeOrderAtom = planOperationAtom(
  ({ orderId }: { orderId: string }) =>
    (plan) =>
      removeOrder(plan, orderId),
);
export const clearOrdersAtom = planOperationAtom<object>(() => clearOrders);
export const copyOrderAtom = planOperationAtom(({ orderId }: { orderId: string }) => {
  const newIds = repeatableIds();
  return (plan) => copyOrder(plan, orderId, newIds());
});
export const moveOrderAtom = planOperationAtom(
  ({ orderId, toIndex }: { orderId: string; toIndex: number }) =>
    (plan) =>
      moveOrder(plan, orderId, toIndex),
);
export const toggleHoldAtom = planOperationAtom(
  ({ orderId }: { orderId: string }) =>
    (plan) =>
      toggleHold(plan, orderId),
);
/**
 * Holds the plan or releases it. Releasing turns on the SPU its orders achieve; holding leaves the
 * months' SPU as they are.
 */
export const togglePlanHoldAtom = planOperationAtom<object>(() => togglePlanHold);
export const toggleBenefitAtom = planOperationAtom(
  ({ benefitId }: { benefitId: string }) =>
    (plan) =>
      toggleBenefit(plan, benefitId),
);
export const addBenefitAtom = planOperationAtom(
  ({ benefit }: { benefit: Benefit }) =>
    (plan) =>
      addBenefit(plan, benefit),
);
export const removeBenefitAtom = planOperationAtom(
  ({ benefitId }: { benefitId: string }) =>
    (plan) =>
      removeBenefit(plan, benefitId),
);
/** `change` gets the benefit as it is when the change is applied, like the plan changes. */
export const updateBenefitAtom = planOperationAtom(
  ({ benefitId, change }: { benefitId: string; change: (benefit: Benefit) => Benefit }) =>
    (plan) =>
      updateBenefit(plan, benefitId, change),
);
/**
 * Attaches the plan to an official event: its period and benefits become the event's, the fixed
 * campaigns stay as they are, and the orders stay, those outside the new period moved to `today`
 * or the nearest day of it.
 */
export const attachToEventAtom = planOperationAtom(
  ({ event, today }: { event: OfficialEvent; today: string }) => {
    const newIds = repeatableIds();
    return (plan) => attachToEvent(plan, event, newIds(), today);
  },
);
/**
 * Carries the plan over to another event from `previous`, its event before: attaches it as
 * `attachToEventAtom` does, and releases its hold.
 */
export const carryOverToEventAtom = planOperationAtom(
  ({
    event,
    previous,
    today,
  }: {
    event: OfficialEvent;
    previous: OfficialEvent | undefined;
    today: string;
  }) => {
    const newIds = repeatableIds();
    return (plan) => carryOverToEvent(plan, event, newIds(), today, previous);
  },
);
