import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api';

// Keys contain the trip's secret link key, so they must stay in memory and never be logged or sent anywhere.
export const tripQueryKey = (tripKey: string) => ['trip', tripKey] as const;
export const BALANCES_KEY = ['balances'] as const;

/** Worth another try: no response at all, or a server fault. A 4xx would only fail again. */
const isTransient = (e: Error) => !(e instanceof ApiError) || e.status === undefined || e.status >= 500;
const retry = (failures: number, e: Error) => failures < 2 && isTransient(e);

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      // "always": report being offline as an error instead of waiting silently for a connection.
      queries: { retry, networkMode: 'always' },
      // Every write is safe to repeat (see the entry id in server/app.ts).
      mutations: { retry, networkMode: 'always' },
    },
  });
