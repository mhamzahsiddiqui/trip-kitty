// Edits to a trip, described as data so they can be shown before the server has saved them.
// The screen is always "what the server last said" plus the changes still being saved, applied in order. Nothing has
// to be rolled back by hand: a failed change simply stops being applied, and a refresh can't wipe out a pending one.
import { api } from '../api';
import { computeShares } from '../../shared/money';
import type { Currency, Entry, EntryInput, Member, MemberId, MemberInput, Timestamp, Trip, TripWithEntries } from '../../shared/types';

export type TripChange =
  | { type: 'saveEntry'; id: string; isNew: boolean; input: EntryInput; at: Timestamp }
  | { type: 'deleteEntry'; entry: Entry }
  | { type: 'updateMember'; id: MemberId; input: MemberInput }
  | { type: 'updateTrip'; input: { name: string; currency: Currency } };

export interface TrackedChange {
  mutationId: number;
  status: 'idle' | 'pending' | 'error' | 'success';
  change: TripChange;
  error: string;
}

/** Chosen by the app, so that retrying a save can't add the expense twice. (randomUUID needs https; this doesn't.) */
export const newEntryId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

// Same order as the API: newest day first, then most recently added.
const newestFirst = (a: Entry, b: Entry) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1);
const withEntry = (data: TripWithEntries, entry: Entry): TripWithEntries => ({
  ...data,
  entries: [...data.entries.filter((e) => e.id !== entry.id), entry].sort(newestFirst),
});
const withoutEntry = (data: TripWithEntries, id: string): TripWithEntries => ({ ...data, entries: data.entries.filter((e) => e.id !== id) });
const withMember = (trip: Trip, id: MemberId, input: MemberInput): Trip => ({
  ...trip,
  members: trip.members.map((m): Member => (m.id === id ? { ...m, ...input } : m)),
});

/** What the trip will look like once the server has saved `change`. Applying it twice changes nothing more. */
export function applyChange(data: TripWithEntries, change: TripChange): TripWithEntries {
  switch (change.type) {
    case 'saveEntry': {
      const { id, input, at } = change;
      const stored = { id, createdAt: data.entries.find((e) => e.id === id)?.createdAt ?? at, updatedAt: at };
      const entry: Entry =
        input.kind === 'payment'
          ? { ...input, ...stored }
          : { ...input, ...stored, shares: computeShares(input, data.trip.members, data.trip.currency).shares ?? {} };
      return withEntry(data, entry);
    }
    case 'deleteEntry':
      return withoutEntry(data, change.entry.id);
    case 'updateMember':
      return { ...data, trip: withMember(data.trip, change.id, change.input) };
    case 'updateTrip':
      return { ...data, trip: { ...data.trip, ...change.input } };
  }
}

/** Sends a change, and resolves to how the server's reply updates the loaded trip. */
export async function sendChange(tripKey: string, change: TripChange): Promise<(data: TripWithEntries) => TripWithEntries> {
  switch (change.type) {
    case 'saveEntry': {
      const { id, isNew, input } = change;
      const { entry } = await (isNew ? api.addEntry(tripKey, { ...input, id }) : api.updateEntry(tripKey, id, input));
      return (data) => withEntry(data, entry);
    }
    case 'deleteEntry':
      await api.deleteEntry(tripKey, change.entry.id);
      return (data) => withoutEntry(data, change.entry.id);
    case 'updateMember': {
      const { trip } = await api.updateMember(tripKey, change.id, change.input);
      return (data) => ({ ...data, trip });
    }
    case 'updateTrip': {
      const { trip } = await api.updateTrip(tripKey, change.input);
      return (data) => ({ ...data, trip });
    }
  }
}

const targetOf = (c: TripChange) => {
  switch (c.type) {
    case 'saveEntry':
      return `entry ${c.id}`;
    case 'deleteEntry':
      return `entry ${c.entry.id}`;
    case 'updateMember':
      return `member ${c.id}`;
    case 'updateTrip':
      return 'trip';
  }
};

/** Failed changes the user still has to deal with. A later change to the same thing replaces an earlier failure. */
export const unresolved = (changes: readonly TrackedChange[]) =>
  changes.filter((c, i) => c.status === 'error' && !changes.slice(i + 1).some((later) => targetOf(later.change) === targetOf(c.change)));

/** True for an entry added here that the server doesn't have yet, so editing it must still create it. */
export const isUnsaved = (changes: readonly TrackedChange[], id: string) => {
  const last = changes.filter(({ change: c }) => c.type === 'saveEntry' && c.isNew && c.id === id).at(-1);
  return last?.status === 'pending' || last?.status === 'error';
};

const entryLabel = (e: EntryInput) => (e.kind === 'expense' ? `“${e.desc}”` : 'the payment');

export function failureText(c: TripChange): string {
  switch (c.type) {
    case 'saveEntry':
      return `Couldn’t save ${entryLabel(c.input)}`;
    case 'deleteEntry':
      return `Couldn’t delete ${entryLabel(c.entry)}`;
    case 'updateMember':
      return `Couldn’t save ${c.input.name}’s details`;
    case 'updateTrip':
      return 'Couldn’t save the trip details';
  }
}

export function successText(c: TripChange): string {
  if (c.type === 'deleteEntry') return 'Deleted';
  if (c.type !== 'saveEntry') return 'Saved';
  if (c.input.kind === 'payment') return 'Payment recorded';
  return c.isNew ? 'Expense added' : 'Expense updated';
}
