import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { cacheBalances, cachedBalances, getMe, type RecentTrip } from '../lib/local';
import { standingAcross } from '../lib/standing';
import type { TripBalance } from '../../shared/types';

/** Cached balances, unless one is missing for a trip that counts: totals that leave a trip out would be wrong. */
function completeCache(trips: readonly RecentTrip[]) {
  const cached = cachedBalances();
  return cached && trips.every((t) => !getMe(t.key) || cached.some((b) => b.key === t.key)) ? cached : null;
}

/** Where you stand across the trips on this device. Shows the last known amounts at once, then refreshes them. */
export function useStanding(trips: readonly RecentTrip[]) {
  const [balances, setBalances] = useState<TripBalance[] | null>(() => completeCache(trips));
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(() => {
    const asked = trips.flatMap(({ key }) => {
      const me = getMe(key);
      return me ? [{ key, me }] : [];
    });
    if (!asked.length) return;
    api.getBalances(asked).then(
      (res) => {
        setBalances(res.trips);
        setFailed(false);
        cacheBalances(res.trips);
      },
      () => setFailed(true),
    );
  }, [trips]);

  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  return useMemo(() => {
    const known = new Map(balances?.map((b) => [b.key, b]));
    const needsMe = trips.filter((t) => !getMe(t.key) || known.get(t.key)?.people === null);
    const counted = trips.filter((t) => !needsMe.includes(t));
    return {
      /** Null until there is something to show. */
      standing: balances && standingAcross(counted.flatMap((t) => known.get(t.key) ?? [])),
      hasCounted: counted.length > 0,
      /** Trips left out because this device doesn't know which member you are. */
      needsMe,
      failed,
      refresh,
    };
  }, [balances, failed, refresh, trips]);
}
