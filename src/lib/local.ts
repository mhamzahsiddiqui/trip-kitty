// Per-device memory: trips you've opened, and which person you are on each trip.
import type { MemberId, Trip } from '../../shared/types';

const RECENT = 'tk.recent';
const ME = 'tk.me.';

export interface RecentTrip {
  key: string;
  name: string;
  currency: string;
  people: string[];
  seenAt: number;
}

const read = <T>(k: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode: ignore */
  }
};

export const recentTrips = () => read<RecentTrip[]>(RECENT, []);
export function rememberTrip(trip: Pick<Trip, 'key' | 'name' | 'currency' | 'members'>) {
  const list = recentTrips().filter((t) => t.key !== trip.key);
  list.unshift({ key: trip.key, name: trip.name, currency: trip.currency, people: trip.members.map((m) => m.name), seenAt: Date.now() });
  write(RECENT, list.slice(0, 30));
}
export function forgetTrip(key: string) {
  write(
    RECENT,
    recentTrips().filter((t) => t.key !== key),
  );
  try {
    localStorage.removeItem(ME + key);
  } catch {
    /* ignore */
  }
}
export const getMe = (key: string) => read<MemberId | null>(ME + key, null);
export const setMe = (key: string, memberId: MemberId | null) => write(ME + key, memberId);
