import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, errorMessage } from '../api';
import { balances, settlePlan, type Balances } from '../../shared/money';
import { forgetTrip, rememberTrip } from '../lib/local';
import type { Entry, Transfer, Trip, TripWithEntries } from '../../shared/types';

const POLL_MS = 20_000;

export interface TripView {
  trip: Trip;
  entries: Entry[];
  totals: Balances;
  /** Suggested settle-up payments. */
  plan: Transfer[];
}

/** Loads a trip, then keeps it in sync with friends' changes by polling while the tab is visible. */
export function useTrip(tripKey: string) {
  const [data, setData] = useState<TripWithEntries | null>(null);
  const [error, setError] = useState('');

  // State is only set once the request settles, never synchronously inside the effect below.
  const reload = useCallback(
    () =>
      api.getTrip(tripKey).then(
        (d) => {
          setData(d);
          setError('');
          rememberTrip(d.trip);
        },
        (e: unknown) => {
          if (e instanceof ApiError && e.status === 404) forgetTrip(tripKey);
          setError(errorMessage(e));
        },
      ),
    [tripKey],
  );

  useEffect(() => {
    void reload();
    const tick = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    const t = setInterval(tick, POLL_MS);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', tick);
    };
  }, [reload]);

  const view = useMemo<TripView | null>(() => {
    if (!data) return null;
    const totals = balances(data.trip.members, data.entries);
    return { ...data, totals, plan: settlePlan(totals.net) };
  }, [data]);

  /** Swap in a trip returned by a write (e.g. after sending an email) without refetching. */
  const replaceTrip = useCallback((trip: Trip) => setData((d) => d && { ...d, trip }), []);

  return { view, error, reload, replaceTrip };
}
