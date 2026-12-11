import type { Plan, Shop, SpuMonth } from "@workspaces/domain";
import { atom } from "jotai";
import { atomWithQuery } from "jotai-tanstack-query";
import { repositoryAtom } from "./repository.ts";
import {
  defaultProfile,
  plansQueryOptions,
  shopsQueryOptions,
  profileQueryOptions,
  spuMonthsQueryOptions,
  noticeReadsQueryOptions,
  storageHealthQueryOptions,
  quarantineQueryOptions,
} from "./queries.ts";

export const plansQuery = atomWithQuery((get) =>
  plansQueryOptions({ repository: get(repositoryAtom) }),
);
export const shopsQuery = atomWithQuery((get) =>
  shopsQueryOptions({ repository: get(repositoryAtom) }),
);

export const retryPlanPageLoad = atom(null, (get) => {
  const plansResult = get(plansQuery);
  const shopsResult = get(shopsQuery);
  if (plansResult.isError) void plansResult.refetch();
  if (shopsResult.isError) void shopsResult.refetch();
});
export const profileQuery = atomWithQuery((get) =>
  profileQueryOptions({ repository: get(repositoryAtom) }),
);
export const spuMonthsQuery = atomWithQuery((get) =>
  spuMonthsQueryOptions({ repository: get(repositoryAtom) }),
);

/** The notices read on this device or one it syncs with. None until read: unknown on the server. */
export const noticeReadsQuery = atomWithQuery((get) =>
  noticeReadsQueryOptions({ repository: get(repositoryAtom) }),
);

/** Read health again after all stored data is read, since reading can quarantine rows. */
export const storageHealthQuery = atomWithQuery((get) => {
  const repository = get(repositoryAtom);
  const plansResult = get(plansQuery);
  const shopsResult = get(shopsQuery);
  const profileResult = get(profileQuery);
  const spuMonthsResult = get(spuMonthsQuery);
  return storageHealthQueryOptions(
    { repository },
    {
      enabled:
        plansResult.isSuccess &&
        shopsResult.isSuccess &&
        profileResult.isSuccess &&
        spuMonthsResult.isSuccess,
      dataUpdatedAt: [
        plansResult.dataUpdatedAt,
        shopsResult.dataUpdatedAt,
        profileResult.dataUpdatedAt,
        spuMonthsResult.dataUpdatedAt,
      ],
    },
  );
});

/** The rows set aside because they failed validation, read only while someone looks at them. */
export const quarantineQuery = atomWithQuery((get) =>
  quarantineQueryOptions({ repository: get(repositoryAtom) }),
);

const noPlans: Plan[] = [];
const noShops: Shop[] = [];
const noSpuMonths: SpuMonth[] = [];
const fallbackProfile = defaultProfile();

export const plans = atom((get) => get(plansQuery).data ?? noPlans);
export const shops = atom((get) => get(shopsQuery).data ?? noShops);
export const profile = atom((get) => get(profileQuery).data ?? fallbackProfile);
export const spuMonths = atom((get) => get(spuMonthsQuery).data ?? noSpuMonths);
