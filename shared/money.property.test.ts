// Property-based tests: rules that must hold for every trip, checked against generated ones.
// A failure prints the smallest failing case and a seed to replay it. `fc.assert` is async: always await it.
import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { balances, computeShares, settlePlan, splitAmount, type LedgerEntry } from './money';
import type { Paise } from './types';

const MAX_AMOUNT = 1e11; // the API's limit for one entry

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const membersOf = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, name: `Member ${i}` }));

const members = fc.integer({ min: 2, max: 10 }).map(membersOf);
// Pick a scale first: balances of a paisa or two are where rounding mistakes show, and big amounts alone never produce them.
const scale = fc.constantFrom(5, 1000, MAX_AMOUNT);
const amountUpTo = (max: Paise) => fc.integer({ min: 1, max });
const amount = scale.chain(amountUpTo);

/** A trip with any mix of expenses and payments, including people paying back more than they owe. */
const trip = fc.tuple(members, scale).chain(([ms, max]) => {
  const amount = amountUpTo(max);
  const ids = ms.map((m) => m.id);
  const expense = fc
    .record({ amount, paidBy: fc.constantFrom(...ids), among: fc.subarray(ids, { minLength: 1 }) })
    .map(({ amount, paidBy, among }): LedgerEntry => ({
      kind: 'expense',
      amount,
      paidBy,
      shares: splitAmount(
        amount,
        among.map((id) => ({ id, w: 1 })),
      ),
    }));
  const payment = fc
    .record({ amount, pair: fc.shuffledSubarray(ids, { minLength: 2, maxLength: 2 }) })
    .map(({ amount, pair }): LedgerEntry => ({ kind: 'payment', amount, from: pair[0] ?? '', to: pair[1] ?? '' }));
  return fc.record({ members: fc.constant(ms), entries: fc.array(fc.oneof(expense, payment), { maxLength: 30 }) });
});

describe('settle-up', () => {
  test('balances always sum to zero', async () => {
    await fc.assert(
      fc.property(trip, ({ members, entries }) => {
        expect(sum(Object.values(balances(members, entries).net))).toBe(0);
      }),
    );
  });

  test('making the suggested payments leaves everyone at exactly zero', async () => {
    await fc.assert(
      fc.property(trip, ({ members, entries }) => {
        const payments = settlePlan(balances(members, entries).net).map((p): LedgerEntry => ({ kind: 'payment', ...p }));
        const after = balances(members, [...entries, ...payments]);
        expect(Object.values(after.net).filter((v) => v !== 0)).toEqual([]);
      }),
    );
  });

  test('needs at most n−1 payments for the n people who are not already settled', async () => {
    await fc.assert(
      fc.property(trip, ({ members, entries }) => {
        const { net } = balances(members, entries);
        const unsettled = Object.values(net).filter((v) => v !== 0).length;
        expect(settlePlan(net).length).toBeLessThanOrEqual(Math.max(0, unsettled - 1));
      }),
    );
  });

  test('every payment is a positive whole number of paise from someone who owes to someone who is owed', async () => {
    await fc.assert(
      fc.property(trip, ({ members, entries }) => {
        const { net } = balances(members, entries);
        for (const p of settlePlan(net)) {
          expect(Number.isSafeInteger(p.amount)).toBe(true);
          expect(p.amount).toBeGreaterThan(0);
          expect(p.from).not.toBe(p.to);
          expect(net[p.from]).toBeLessThan(0);
          expect(net[p.to]).toBeGreaterThan(0);
        }
      }),
    );
  });
});

describe('splits', () => {
  const expectExactTotal = (shares: Record<string, Paise> | undefined, total: Paise) => {
    const parts = Object.values(shares ?? {});
    expect(parts.every((p) => Number.isSafeInteger(p) && p >= 0)).toBe(true);
    expect(sum(parts)).toBe(total);
  };

  test('an equal split adds up to the total, and nobody pays over a paisa more than anyone else', async () => {
    await fc.assert(
      fc.property(members, amount, (ms, total) => {
        const include = Object.fromEntries(ms.map((m) => [m.id, true]));
        const { shares } = computeShares({ amount: total, split: { type: 'equal', include } }, ms);
        expectExactTotal(shares, total);
        const parts = Object.values(shares ?? {});
        expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
      }),
    );
  });

  test('a split by shares either adds up to the total or is rejected, whatever is typed', async () => {
    const typed = fc.oneof(fc.integer({ min: 0, max: 20 }), fc.double({ min: 0, max: 1e9, noNaN: true }), fc.double({ min: 0, noNaN: true })).map(String);
    await fc.assert(
      fc.property(fc.array(typed, { minLength: 2, maxLength: 10 }), amount, (values, total) => {
        const ms = membersOf(values.length);
        const vals = Object.fromEntries(values.map((v, i) => [`m${i}`, v]));
        const { shares, error } = computeShares({ amount: total, split: { type: 'shares', vals } }, ms);
        if (!error) expectExactTotal(shares, total);
      }),
    );
  });

  test('a split by percentages that total 100 adds up to the total', async () => {
    // Cut 0–100% at random points, in hundredths of a percent.
    const percentages = fc
      .array(fc.integer({ min: 0, max: 10000 }), { minLength: 1, maxLength: 9 })
      .map((cuts) => [...cuts, 10000].sort((a, b) => a - b).map((c, i, all) => ((c - (all[i - 1] ?? 0)) / 100).toFixed(2)));
    await fc.assert(
      fc.property(percentages, amount, (values, total) => {
        const ms = membersOf(values.length);
        const vals = Object.fromEntries(values.map((v, i) => [`m${i}`, v]));
        const { shares, error } = computeShares({ amount: total, split: { type: 'percent', vals } }, ms);
        expect(error).toBeUndefined();
        expectExactTotal(shares, total);
      }),
    );
  });
});
