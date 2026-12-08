// Pure helpers for presenting a trip's data.
import type { Entry, IsoDate, Member, MemberId } from '../../shared/types';

export const memberName = (members: readonly Member[], id: MemberId) => members.find((m) => m.id === id)?.name || 'Someone';

/** Entries arrive newest first; group consecutive ones by date for the day headings. */
export function groupByDate(entries: readonly Entry[]) {
  const groups: { date: IsoDate; items: Entry[] }[] = [];
  for (const e of entries) {
    const g = groups[groups.length - 1];
    if (g?.date === e.date) g.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }
  return groups;
}

/** People who appear on any expense or payment, so can't be removed from the trip. */
export function involvedMemberIds(entries: readonly Entry[]) {
  const ids = new Set<MemberId>();
  for (const e of entries) {
    if (e.kind === 'payment') {
      ids.add(e.from);
      ids.add(e.to);
    } else {
      ids.add(e.paidBy);
      Object.keys(e.shares).forEach((id) => ids.add(id));
    }
  }
  return ids;
}

export const expenseCount = (entries: readonly Entry[]) => entries.filter((e) => e.kind === 'expense').length;
