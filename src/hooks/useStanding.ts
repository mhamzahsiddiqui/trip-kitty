import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { cacheBalances, cachedBalances, getMe, type RecentTrip } from '../lib/local';
import { BALANCES_KEY } from '../lib/query';
import { standingAcross } from '../lib/standing';
import type { BalanceQuery } from '../../shared/types';

/** Cached balances, unless one is missing for a trip that counts: totals that leave a trip out would be wrong. */
function completeCache(asked: readonly BalanceQuery[]) {
  const cached = cachedBalances();
  return cached && asked.every(({ key }) => cached.some((b) => b.key === key)) ? cached : undefined;
}

async function fetchBalances(asked: BalanceQuery[]) {
  const { trips } = await api.getBalances(asked);
  cacheBalances(trips);
  return trips;
}

/** Where you stand across the trips on this device. Shows the last known amounts at once, then refreshes them. */
export function useStanding(trips: readonly RecentTrip[]) {
  const asked = useMemo(
    () =>
      trips.flatMap(({ key }) => {
        const me = getMe(key);
        return me ? [{ key, me }] : [];
      }),
    [trips],
  );
  const {
    data: balances,
    isError: failed,
    refetch,
  } = useQuery({
    queryKey: [...BALANCES_KEY, asked],
    queryFn: () => fetchBalances(asked),
    enabled: asked.length > 0,
    initialData: () => completeCache(asked),
    initialDataUpdatedAt: 0, // from an earlier visit, so always refresh it
  });

  return useMemo(() => {
    const known = new Map(balances?.map((b) => [b.key, b]));
    const needsMe = trips.filter((t) => !getMe(t.key) || known.get(t.key)?.people === null);
    const counted = trips.filter((t) => !needsMe.includes(t));
    return {
      /** Null until there is something to show. */
      standing: balances ? standingAcross(counted.flatMap((t) => known.get(t.key) ?? [])) : null,
      hasCounted: counted.length > 0,
      /** Trips left out because this device doesn't know which member you are. */
      needsMe,
      failed,
      refresh: () => void refetch(),
    };
  }, [balances, failed, refetch, trips]);
}
