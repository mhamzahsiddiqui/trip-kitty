import { describe, expect, test } from 'vitest';
import { standingAcross } from './standing';
import type { Currency, TripBalance } from '../../shared/types';

type Person = [name: string, amount: number, contact?: { phone?: string; email?: string }];
const trip = (name: string, people: Person[], currency: Currency = 'INR'): TripBalance => ({
  key: name.toLowerCase(),
  name,
  currency,
  people: people.map(([who, amount, contact]) => ({ person: { name: who, phone: '', email: '', ...contact }, amount })),
});
const summary = (trips: TripBalance[]) => standingAcross(trips).people.map((p) => [p.name, p.trips.map((t) => t.trip)]);

test('adds up one person across trips, and keeps what you owe separate from what you get back', () => {
  const s = standingAcross([
    trip('Delhi', [['Simran', -120000]]),
    trip('Hyderabad', [['Simran', 320000]]),
    trip('Uzbekistan', [['Simran', 125000]]),
    trip('Saudi', []),
  ]);
  expect(s.getBack).toEqual([{ currency: 'INR', amount: 445000 }]);
  expect(s.owe).toEqual([{ currency: 'INR', amount: 120000 }]);
  expect(s.people).toHaveLength(1);
  expect(s.people[0]?.overall).toEqual([{ currency: 'INR', amount: 325000 }]);
  expect(s.people[0]?.trips.map((t) => [t.trip, t.amount])).toEqual([
    ['Hyderabad', 320000],
    ['Uzbekistan', 125000],
    ['Delhi', -120000],
  ]);
});

test('never adds different currencies together', () => {
  const s = standingAcross([trip('Goa', [['Simran', 1000]]), trip('London', [['Simran', 500]], 'GBP')]);
  expect(s.getBack).toEqual([
    { currency: 'INR', amount: 1000 },
    { currency: 'GBP', amount: 500 },
  ]);
  expect(s.people[0]?.overall).toHaveLength(2);
});

test('lists the largest overall balance first', () => {
  expect(summary([trip('Goa', [['Ravi', 100], ['Sara', -900]])]).map(([name]) => name)).toEqual(['Sara', 'Ravi']); // prettier-ignore
});

test('skips trips where you are no longer a member', () => {
  expect(standingAcross([{ key: 'goa', name: 'Goa', currency: 'INR', people: null }])).toEqual({ getBack: [], owe: [], people: [] });
});

describe('matching people by name', () => {
  test('ignores capitals and extra spaces', () => {
    expect(summary([trip('Goa', [['Simran  Kaur', 200]]), trip('Delhi', [['simran kaur ', 100]])])).toEqual([['Simran  Kaur', ['Goa', 'Delhi']]]);
  });

  test('uses the full name', () => {
    expect(summary([trip('Goa', [['Simran', 200]]), trip('Delhi', [['Simran K', 100]])])).toHaveLength(2);
  });

  test('treats the same phone written differently as one person', () => {
    expect(summary([trip('Goa', [['Ravi', 200, { phone: '98765 43210' }]]), trip('Delhi', [['Ravi', 100, { phone: '+91 9876543210' }]])])).toHaveLength(1);
  });

  test('keeps namesakes with different phones or emails apart', () => {
    expect(summary([trip('Goa', [['Ravi', 200, { phone: '9876543210' }]]), trip('Delhi', [['Ravi', 100, { phone: '9000000000' }]])])).toHaveLength(2);
    expect(summary([trip('Goa', [['Ravi', 200, { email: 'a@x.com' }]]), trip('Delhi', [['Ravi', 100, { email: 'b@x.com' }]])])).toHaveLength(2);
  });

  test('keeps two people with the same name on one trip apart', () => {
    expect(summary([trip('Goa', [['Ravi', 200], ['Ravi', 100]])])).toHaveLength(2); // prettier-ignore
  });

  test('does not guess which namesake someone is', () => {
    const trips = [
      trip('Manali', [['Ravi', 300]]),
      trip('Goa', [['Ravi', 200, { phone: '9876543210' }]]),
      trip('Delhi', [['Ravi', 100, { phone: '9000000000' }]]),
    ];
    expect(summary(trips)).toEqual([
      ['Ravi', ['Manali']],
      ['Ravi', ['Goa']],
      ['Ravi', ['Delhi']],
    ]);
  });
});
