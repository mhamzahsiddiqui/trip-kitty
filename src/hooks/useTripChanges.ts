import { useMemo } from 'react';
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import { errorMessage } from '../api';
import { useToast } from '../components/toast-context';
import { failureText, sendChange, successText, type TrackedChange, type TripChange } from '../lib/changes';
import { BALANCES_KEY, tripQueryKey } from '../lib/query';
import type { TripWithEntries } from '../../shared/types';

const KEEP_FAILED_MS = 30 * 60_000;

/** Saves edits to a trip in the background, and tracks each one so the screen can already show it. */
export function useTripChanges(tripKey: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutationKey = useMemo(() => ['trip-change', tripKey], [tripKey]);

  const { mutate: submit } = useMutation({
    mutationKey,
    // One at a time per trip, so two quick edits reach the server in the order they were made.
    scope: { id: `trip-change ${tripKey}` },
    gcTime: KEEP_FAILED_MS, // leaving the trip and coming back still offers "Try again"
    mutationFn: (change: TripChange) => sendChange(tripKey, change),
    onSuccess: async (update, change) => {
      const queryKey = tripQueryKey(tripKey);
      // A refresh that started before this save would bring back the old data.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<TripWithEntries>(queryKey, (data) => data && update(data));
      toast(successText(change));
    },
    onError: (_error, change) => toast(failureText(change)),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: BALANCES_KEY });
      // With more saves queued, the last one refreshes the trip.
      if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries({ queryKey: tripQueryKey(tripKey) });
    },
  });

  const changes = useMutationState<TrackedChange>({
    filters: { mutationKey },
    select: ({ mutationId, state }) => ({
      mutationId,
      status: state.status,
      change: state.variables as TripChange,
      error: state.error ? errorMessage(state.error) : '',
    }),
  });

  const discard = (mutationId: number) => {
    const cache = queryClient.getMutationCache();
    const mutation = cache.getAll().find((m) => m.mutationId === mutationId);
    if (mutation) cache.remove(mutation);
  };

  return { changes, submit, discard };
}
