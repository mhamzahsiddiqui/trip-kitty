import { expect, test } from 'vitest';
import { expenseCount, groupByDate, involvedMemberIds, memberName } from './trip';
import type { Entry } from '../../shared/types';

const base = { amount: 1000, createdAt: 0, updatedAt: 0 };
const entries: Entry[] = [
  { ...base, id: '3', kind: 'payment', from: 'c', to: 'a', date: '2026-12-09', note: '' },
  {
    ...base,
    id: '2',
    kind: 'expense',
    desc: 'Lunch',
    paidBy: 'a',
    date: '2026-12-09',
    split: { type: 'equal', include: {}, vals: {} },
    shares: { a: 500, b: 500 },
  },
  { ...base, id: '1', kind: 'expense', desc: 'Cab', paidBy: 'a', date: '2026-12-08', split: { type: 'equal', include: {}, vals: {} }, shares: { a: 1000 } },
];

test('groupByDate keeps order and groups consecutive days', () => {
  expect(groupByDate(entries).map((g) => [g.date, g.items.map((e) => e.id)])).toEqual([
    ['2026-12-09', ['3', '2']],
    ['2026-12-08', ['1']],
  ]);
});

test('involvedMemberIds covers payers, payees and anyone with a share', () => {
  expect([...involvedMemberIds(entries)].sort()).toEqual(['a', 'b', 'c']);
  expect(involvedMemberIds([]).size).toBe(0);
});

test('expenseCount ignores payments', () => {
  expect(expenseCount(entries)).toBe(2);
});

test('memberName falls back for unknown ids', () => {
  expect(memberName([{ id: 'a', name: 'Aman', phone: '', email: '' }], 'zzz')).toBe('Someone');
});
