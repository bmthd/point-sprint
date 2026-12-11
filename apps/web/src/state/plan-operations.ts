import * as domain from "@workspaces/domain";
import { atom, type Getter } from "jotai";

import * as derived from "./derived.ts";
import * as mutations from "./mutations.ts";
import type { SavedPlans, ShopChange } from "./mutations.ts";
import * as queries from "./query-atoms.ts";

/**
 * New ids that come out the same each time the returned function is called again, so a change
 * applied to the cache and then to the repository creates the same ids in both.
 */
function repeatableIds() {
  const ids: string[] = [];
  return () => {
    let index = 0;
    return () => {
      const id = ids[index] ?? domain.newId();
      ids[index++] = id;
      return id;
    };
  };
}

/**
 * A write-only atom that saves a change through `mutations.savePlan`. `toChange` turns the arguments into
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
function planOperationAtom<TArgs>(toChange: (args: TArgs) => (plan: domain.Plan) => domain.Plan) {
  return atom(
    null,
    async (get, _set, { planId, shop, ...args }: { planId: string; shop?: ShopChange } & TArgs) => {
      const change = toChange(args as unknown as TArgs);
      const saved = await get(mutations.savePlan).mutateAsync({
        planId,
        change: (plan) => {
          if (!plan) throw new Error(`plan ${planId} does not exist`);
          return change(plan);
        },
        shop,
      });
      const saveMonth = get(mutations.saveSpuMonth).mutateAsync;
      await Promise.all(
        newlyAchieved(get, saved).map(({ accountId, month, benefitId }) =>
          saveMonth({ accountId, month, change: (ids) => domain.enableSpu(ids, [benefitId]) }),
        ),
      );
      return saved;
    },
  );
}

/** The SPU that the saved change newly achieves. */
function newlyAchieved(get: Getter, { before, after }: SavedPlans): domain.SpuAchievement[] {
  const settings = get(derived.accountSettings);
  const effective = (plans: domain.Plan[]) =>
    plans.map((plan) => domain.withEffectiveAccount(plan, settings));
  return domain.newlyAchievedSpu(effective(before), effective(after), get(queries.shops));
}

export const addOrder = planOperationAtom(
  ({ order }: { order: domain.Order }) =>
    (plan) =>
      domain.addOrder(plan, order),
);
export const updateOrder = planOperationAtom(
  ({ order }: { order: domain.Order }) =>
    (plan) =>
      domain.updateOrder(plan, order),
);
/**
 * Saves the order a form describes with the shop it names, in one write: adds it, or replaces the
 * saved order of the same id. A failed save leaves neither the order nor a new shop behind.
 */
export const saveOrderDraft = atom(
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
      draft: { order: domain.Order; shopChange: ShopChange | undefined };
      isNew: boolean;
    },
  ) => {
    const selected = get(queries.shops).find((shop) => shop.id === draft.order.shopId);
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
    return set(isNew ? addOrder : updateOrder, {
      planId,
      order: draft.order,
      shop,
    });
  },
);
export const removeOrder = planOperationAtom(
  ({ orderId }: { orderId: string }) =>
    (plan) =>
      domain.removeOrder(plan, orderId),
);
export const clearOrders = planOperationAtom<object>(() => domain.clearOrders);
export const copyOrder = planOperationAtom(({ orderId }: { orderId: string }) => {
  const newIds = repeatableIds();
  return (plan) => domain.copyOrder(plan, orderId, newIds());
});
export const moveOrder = planOperationAtom(
  ({ orderId, toIndex }: { orderId: string; toIndex: number }) =>
    (plan) =>
      domain.moveOrder(plan, orderId, toIndex),
);
export const toggleHold = planOperationAtom(
  ({ orderId }: { orderId: string }) =>
    (plan) =>
      domain.toggleHold(plan, orderId),
);
/**
 * Holds the plan or releases it. Releasing turns on the SPU its orders achieve; holding leaves the
 * months' SPU as they are.
 */
export const togglePlanHold = planOperationAtom<object>(() => domain.togglePlanHold);
export const toggleBenefit = planOperationAtom(
  ({ benefitId }: { benefitId: string }) =>
    (plan) =>
      domain.toggleBenefit(plan, benefitId),
);
export const addBenefit = planOperationAtom(
  ({ benefit }: { benefit: domain.Benefit }) =>
    (plan) =>
      domain.addBenefit(plan, benefit),
);
export const removeBenefit = planOperationAtom(
  ({ benefitId }: { benefitId: string }) =>
    (plan) =>
      domain.removeBenefit(plan, benefitId),
);
/** `change` gets the benefit as it is when the change is applied, like the plan changes. */
export const updateBenefit = planOperationAtom(
  ({
    benefitId,
    change,
  }: {
    benefitId: string;
    change: (benefit: domain.Benefit) => domain.Benefit;
  }) =>
    (plan) =>
      domain.updateBenefit(plan, benefitId, change),
);
/**
 * Attaches the plan to an official event: its period and benefits become the event's, the fixed
 * campaigns stay as they are, and the orders stay, those outside the new period moved to `today`
 * or the nearest day of it.
 */
export const attachToEvent = planOperationAtom(
  ({ event, today }: { event: domain.OfficialEvent; today: string }) => {
    const newIds = repeatableIds();
    return (plan) => domain.attachToEvent(plan, event, newIds(), today);
  },
);
/**
 * Carries the plan over to another event from `previous`, its event before: attaches it as
 * `attachToEvent` does, and releases its hold.
 */
export const carryOverToEvent = planOperationAtom(
  ({
    event,
    previous,
    today,
  }: {
    event: domain.OfficialEvent;
    previous: domain.OfficialEvent | undefined;
    today: string;
  }) => {
    const newIds = repeatableIds();
    return (plan) => domain.carryOverToEvent(plan, event, newIds(), today, previous);
  },
);
