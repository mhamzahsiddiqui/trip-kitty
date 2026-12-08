// Ready-to-send text for WhatsApp, SMS and email invites and reminders.
import { fmt } from '../../shared/money';
import type { Member, MemberId, Paise, Transfer, Trip } from '../../shared/types';
import { memberName } from './trip';
import { firstName } from './util';

export interface Message {
  subject: string;
  text: string;
}

type TripInfo = Pick<Trip, 'name' | 'currency' | 'members'>;

export const shareLinkMessage = (trip: TripInfo, link: string): Message => ({
  subject: `Join our ${trip.name} trip on Trip Kitty`,
  text: `Let's split our "${trip.name}" trip costs on Trip Kitty. Add your expenses here: ${link}`,
});

/** `senderName` is the person sending the invite, if they've said which one they are. */
export function inviteMessage(trip: TripInfo, to: Member, senderName: string | null, link: string): Message {
  const who = senderName ? `${firstName(senderName)} has` : "I've";
  return {
    subject: `Join our ${trip.name} trip on Trip Kitty`,
    text: `Hi ${firstName(to.name)}! ${who} added you to our "${trip.name}" trip on Trip Kitty. Add your expenses and see who owes what here: ${link}`,
  };
}

/** Everyone's suggested payments, for the group chat. */
export function settleSummaryMessage(trip: TripInfo, plan: readonly Transfer[], total: Paise, link: string): Message {
  const name = (id: MemberId) => memberName(trip.members, id);
  const lines = plan.map((p) => `• ${name(p.from)} pays ${name(p.to)} ${fmt(p.amount, trip.currency)}`).join('\n');
  return {
    subject: `${trip.name}: settle-up`,
    text: `${trip.name}: settle-up\n${lines}\n\nTotal trip spend: ${fmt(total, trip.currency)}\nDetails: ${link}`,
  };
}

/** What one person owes, for a nudge. */
export function reminderMessage(trip: TripInfo, debtorId: MemberId, plan: readonly Transfer[], link: string): Message {
  const name = (id: MemberId) => memberName(trip.members, id);
  const mine = plan.filter((p) => p.from === debtorId);
  const sum = mine.reduce((a, b) => a + b.amount, 0);
  const owed = mine.map((p) => `${fmt(p.amount, trip.currency)} to ${firstName(name(p.to))}`).join(' and ');
  const total = mine.length > 1 ? ` (${fmt(sum, trip.currency)} total)` : '';
  return {
    subject: `Reminder: ${trip.name} trip`,
    text: `Hi ${firstName(name(debtorId))}! Quick reminder from our ${trip.name} trip: you owe ${owed}${total}. Please send it on UPI when you get a chance. Details: ${link}`,
  };
}
