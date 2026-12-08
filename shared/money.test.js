import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeShares, balances, settlePlan, parseMoney, fmt, waNumber } from './money.js';

const ms = [
  { id: 'a', name: 'Aman' },
  { id: 'b', name: 'Bilal' },
  { id: 'c', name: 'Chitra' },
];

test('equal split hands leftover paise out fairly', () => {
  const r = computeShares({ amount: 10000, split: { type: 'equal', include: { a: true, b: true, c: true } } }, ms);
  assert.deepEqual(r.shares, { a: 3334, b: 3333, c: 3333 });
  assert.equal(r.error, undefined);
});

test('exact split must add up to the total', () => {
  const bad = computeShares({ amount: 100000, split: { type: 'exact', vals: { a: '600', b: '300' } } }, ms);
  assert.equal(bad.error, '₹100 still to assign');
  const ok = computeShares({ amount: 100000, split: { type: 'exact', vals: { a: '600', b: '400' } } }, ms);
  assert.deepEqual(ok.shares, { a: 60000, b: 40000 });
});

test('percent split must total 100', () => {
  assert.match(computeShares({ amount: 10000, split: { type: 'percent', vals: { a: 50, b: 30, c: 10 } } }, ms).error, /90%/);
  assert.deepEqual(computeShares({ amount: 10000, split: { type: 'percent', vals: { a: 50, b: 50 } } }, ms).shares, { a: 5000, b: 5000 });
});

test('shares split is proportional', () => {
  const r = computeShares({ amount: 9000, split: { type: 'shares', vals: { a: 2, b: 1 } } }, ms);
  assert.deepEqual(r.shares, { a: 6000, b: 3000 });
});

test('balances and settle-up', () => {
  const entries = [
    { kind: 'expense', amount: 30000, paidBy: 'a', shares: { a: 10000, b: 10000, c: 10000 } },
    { kind: 'expense', amount: 6000, paidBy: 'b', shares: { a: 3000, c: 3000 } },
  ];
  const { net, total } = balances(ms, entries);
  assert.equal(total, 36000);
  assert.deepEqual(net, { a: 17000, b: -4000, c: -13000 });
  assert.deepEqual(settlePlan(net), [
    { from: 'c', to: 'a', amount: 13000 },
    { from: 'b', to: 'a', amount: 4000 },
  ]);
  const after = balances(ms, [...entries, { kind: 'payment', from: 'c', to: 'a', amount: 13000 }]);
  assert.deepEqual(settlePlan(after.net), [{ from: 'b', to: 'a', amount: 4000 }]);
});

test('helpers', () => {
  assert.equal(parseMoney('1,250.50'), 125050);
  assert.equal(parseMoney(''), null);
  assert.ok(Number.isNaN(parseMoney('-5')));
  assert.equal(fmt(12345678), '₹1,23,456.78');
  assert.equal(waNumber('098765 43210'), '919876543210');
  assert.equal(waNumber('+971 50 123 4567'), '971501234567');
});
