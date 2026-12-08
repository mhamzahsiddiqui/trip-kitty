import { describe, expect, test } from 'vitest';
import { inviteMessage, reminderMessage, settleSummaryMessage } from './messages';
import type { Trip } from '../../shared/types';

const trip: Pick<Trip, 'name' | 'currency' | 'members'> = {
  name: 'Goa',
  currency: 'INR',
  members: [
    { id: 'a', name: 'Aman Verma', phone: '', email: '' },
    { id: 'b', name: 'Bilal', phone: '', email: '' },
    { id: 'c', name: 'Chitra', phone: '', email: '' },
  ],
};
const link = 'https://trip-kitty.test/t/key';
const [aman, bilal] = trip.members as [Trip['members'][number], Trip['members'][number]];

describe('inviteMessage', () => {
  test('names the sender by first name when known', () => {
    expect(inviteMessage(trip, bilal, aman.name, link).text).toBe(
      `Hi Bilal! Aman has added you to our "Goa" trip on Trip Kitty. Add your expenses and see who owes what here: ${link}`,
    );
  });

  test('falls back to first person when the sender is unknown', () => {
    expect(inviteMessage(trip, bilal, null, link).text).toMatch(/^Hi Bilal! I've added you/);
  });
});

describe('reminderMessage', () => {
  const plan = [
    { from: 'b', to: 'a', amount: 30000 },
    { from: 'b', to: 'c', amount: 12050 },
    { from: 'c', to: 'a', amount: 5000 },
  ];

  test('lists only what the debtor owes, with a total when there are several', () => {
    const { subject, text } = reminderMessage(trip, 'b', plan, link);
    expect(subject).toBe('Reminder: Goa trip');
    expect(text).toContain('you owe ₹300 to Aman and ₹120.50 to Chitra (₹420.50 total)');
    expect(text).not.toContain('₹50');
  });

  test('omits the total for a single payment', () => {
    expect(reminderMessage(trip, 'c', plan, link).text).toContain('you owe ₹50 to Aman. Please send');
  });
});

test('settleSummaryMessage lists every payment and the trip total', () => {
  const { text } = settleSummaryMessage(trip, [{ from: 'b', to: 'a', amount: 30000 }], 90000, link);
  expect(text).toBe(`Goa: settle-up\n• Bilal pays Aman Verma ₹300\n\nTotal trip spend: ₹900\nDetails: ${link}`);
});
