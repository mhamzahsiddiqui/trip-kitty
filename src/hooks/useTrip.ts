import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api';
import { balances, settlePlan, type Balances } from '../../shared/money';
import { applyChange, type TrackedChange } from '../lib/changes';
import { forgetTrip, rememberTrip } from '../lib/local';
import { BALANCES_KEY, tripQueryKey } from '../lib/query';
import type { Entry, Transfer, Trip, TripWithEntries } from '../../shared/types';

const POLL_MS = 20_000;

export interface TripView {
  trip: Trip;
  entries: Entry[];
  totals: Balances;
  /** Suggested settle-up payments. */
  plan: Transfer[];
}

async function fetchTrip(tripKey: string) {
  try {
    const data = await api.getTrip(tripKey);
    rememberTrip(data.trip);
    return data;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) forgetTrip(tripKey);
    throw e;
  }
}

/**
 * Loads a trip, then keeps it in sync with friends' changes by polling while the tab is visible.
 * Changes still being saved are applied on top of what the server last returned.
 */
export function useTrip(tripKey: string, changes: readonly TrackedChange[]) {
  const queryClient = useQueryClient();
  const { data, error, refetch } = useQuery({ queryKey: tripQueryKey(tripKey), queryFn: () => fetchTrip(tripKey), refetchInterval: POLL_MS });

  // A failed refresh keeps showing what was loaded before, unless the trip is gone.
  const gone = error instanceof ApiError && error.status === 404;
  const view = useMemo<TripView | null>(() => {
    if (!data || gone) return null;
    const shown = changes.filter((c) => c.status === 'pending').reduce((d, c) => applyChange(d, c.change), data);
    const totals = balances(shown.trip.members, shown.entries);
    return { ...shown, totals, plan: settlePlan(totals.net) };
  }, [data, gone, changes]);

  /** Swap in a trip returned by a write. */
  const replaceTrip = useCallback(
    async (trip: Trip) => {
      const queryKey = tripQueryKey(tripKey);
      await queryClient.cancelQueries({ queryKey }); // a refresh already under way would bring back the old trip
      queryClient.setQueryData<TripWithEntries>(queryKey, (d) => d && { ...d, trip });
    },
    [queryClient, tripKey],
  );
  const reload = useCallback(() => Promise.all([refetch(), queryClient.invalidateQueries({ queryKey: BALANCES_KEY })]), [queryClient, refetch]);

  return { view, error: error?.message ?? '', reload, replaceTrip };
}
