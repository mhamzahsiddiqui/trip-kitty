import { test, expect } from 'vitest';
import { computeShares, balances, settlePlan, parseMoney, fmt, waNumber, type LedgerEntry } from './money';

const ms = [
  { id: 'a', name: 'Aman' },
  { id: 'b', name: 'Bilal' },
  { id: 'c', name: 'Chitra' },
];

test('equal split hands leftover paise out fairly', () => {
  const r = computeShares({ amount: 10000, split: { type: 'equal', include: { a: true, b: true, c: true } } }, ms);
  expect(r.shares).toEqual({ a: 3334, b: 3333, c: 3333 });
  expect(r.error).toBeUndefined();
});

test('exact split must add up to the total', () => {
  const bad = computeShares({ amount: 100000, split: { type: 'exact', vals: { a: '600', b: '300' } } }, ms);
  expect(bad.error).toBe('₹100 still to assign');
  const ok = computeShares({ amount: 100000, split: { type: 'exact', vals: { a: '600', b: '400' } } }, ms);
  expect(ok.shares).toEqual({ a: 60000, b: 40000 });
});

test('percent split must total 100', () => {
  expect(computeShares({ amount: 10000, split: { type: 'percent', vals: { a: 50, b: 30, c: 10 } } }, ms).error).toMatch(/90%/);
  expect(computeShares({ amount: 10000, split: { type: 'percent', vals: { a: 50, b: 50 } } }, ms).shares).toEqual({ a: 5000, b: 5000 });
});

test('shares split is proportional', () => {
  const r = computeShares({ amount: 9000, split: { type: 'shares', vals: { a: 2, b: 1 } } }, ms);
  expect(r.shares).toEqual({ a: 6000, b: 3000 });
});

test('rejects share values too large to calculate with', () => {
  const r = computeShares({ amount: 10000, split: { type: 'shares', vals: { a: '1e308', b: '1' } } }, ms);
  expect(r).toEqual({ amount: 10000, error: 'Check the value for Aman' });
});

test('balances and settle-up', () => {
  const entries: LedgerEntry[] = [
    { kind: 'expense', amount: 30000, paidBy: 'a', shares: { a: 10000, b: 10000, c: 10000 } },
    { kind: 'expense', amount: 6000, paidBy: 'b', shares: { a: 3000, c: 3000 } },
  ];
  const { net, total } = balances(ms, entries);
  expect(total).toBe(36000);
  expect(net).toEqual({ a: 17000, b: -4000, c: -13000 });
  expect(settlePlan(net)).toEqual([
    { from: 'c', to: 'a', amount: 13000 },
    { from: 'b', to: 'a', amount: 4000 },
  ]);
  const after = balances(ms, [...entries, { kind: 'payment', from: 'c', to: 'a', amount: 13000 }]);
  expect(settlePlan(after.net)).toEqual([{ from: 'b', to: 'a', amount: 4000 }]);
});

test('settle-up is not always the fewest payments (documented trade-off)', () => {
  const net = { a: 60000, b: 40000, c: 30000, d: -70000, e: -60000 };
  expect(settlePlan(net)).toEqual([
    { from: 'd', to: 'a', amount: 60000 },
    { from: 'd', to: 'b', amount: 10000 },
    { from: 'e', to: 'b', amount: 30000 },
    { from: 'e', to: 'c', amount: 30000 },
  ]);

  // Three also settle it, because e owes exactly what a is due. Two can't: they would involve at most four of the five people.
  const fewer: LedgerEntry[] = [
    { kind: 'payment', from: 'e', to: 'a', amount: 60000 },
    { kind: 'payment', from: 'd', to: 'b', amount: 40000 },
    { kind: 'payment', from: 'd', to: 'c', amount: 30000 },
  ];
  const paid = balances([], fewer).net;
  expect(Object.entries(net).map(([id, v]) => v + (paid[id] ?? 0))).toEqual([0, 0, 0, 0, 0]);
});

test('helpers', () => {
  expect(parseMoney('1,250.50')).toBe(125050);
  expect(parseMoney('')).toBeNull();
  expect(parseMoney('-5')).toBeNaN();
  expect(fmt(12345678)).toBe('₹1,23,456.78');
  expect(waNumber('098765 43210')).toBe('919876543210');
  expect(waNumber('+971 50 123 4567')).toBe('971501234567');
});
