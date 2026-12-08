// Per-device memory: trips you've opened, and which person you are on each trip.
const RECENT = 'tk.recent';
const ME = 'tk.me.';

const read = (k, fallback) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* private mode: ignore */
  }
};

export const recentTrips = () => read(RECENT, []);
export function rememberTrip(trip) {
  const list = recentTrips().filter((t) => t.key !== trip.key);
  list.unshift({ key: trip.key, name: trip.name, currency: trip.currency, people: trip.members.map((m) => m.name), seenAt: Date.now() });
  write(RECENT, list.slice(0, 30));
}
export function forgetTrip(key) {
  write(RECENT, recentTrips().filter((t) => t.key !== key));
  try {
    localStorage.removeItem(ME + key);
  } catch {
    /* ignore */
  }
}
export const getMe = (key) => read(ME + key, null);
export const setMe = (key, memberId) => write(ME + key, memberId);
