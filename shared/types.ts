// Domain types shared by the React app and the Node.js API.
import type { CURRENCIES, SPLIT_TYPES } from './money';

/** Money in the currency's smallest unit (paise for INR). Always an integer. */
export type Paise = number;
/** Unix epoch milliseconds. */
export type Timestamp = number;
/** Calendar date as YYYY-MM-DD. */
export type IsoDate = string;
export type MemberId = string;

export type Currency = (typeof CURRENCIES)[number];
export type SplitType = (typeof SPLIT_TYPES)[number];

export interface Member {
  id: MemberId;
  name: string;
  phone: string;
  email: string;
  invitedAt?: Timestamp;
  remindedAt?: Timestamp;
}

export type MemberInput = Pick<Member, 'name' | 'phone' | 'email'>;

export interface Trip {
  /** Secret share key; also the URL slug (/t/:key). Holding it grants read/write access. */
  key: string;
  name: string;
  currency: Currency;
  members: Member[];
  emailEnabled: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Split {
  type: SplitType;
  /** For "equal": who is in the split. */
  include: Record<MemberId, boolean>;
  /** For "exact" / "percent" / "shares": the raw value typed for each person. */
  vals: Record<MemberId, string | number>;
}

export type Shares = Record<MemberId, Paise>;

export interface ExpenseInput {
  kind: 'expense';
  desc: string;
  amount: Paise;
  paidBy: MemberId;
  date: IsoDate;
  split: Split;
}

export interface PaymentInput {
  kind: 'payment';
  from: MemberId;
  to: MemberId;
  amount: Paise;
  date: IsoDate;
  note: string;
}

export type EntryInput = ExpenseInput | PaymentInput;

interface Stored {
  id: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** An expense as stored: the server recomputes `shares` from `split` so they always add up. */
export type Expense = ExpenseInput & Stored & { shares: Shares };
export type Payment = PaymentInput & Stored;
export type Entry = Expense | Payment;

/** One suggested settle-up payment. */
export interface Transfer {
  from: MemberId;
  to: MemberId;
  amount: Paise;
}

export type EmailType = 'invite' | 'remind';

export interface TripWithEntries {
  trip: Trip;
  entries: Entry[];
}

/** Asks where `me` stands on a trip. */
export interface BalanceQuery {
  key: Trip['key'];
  me: MemberId;
}

/** What one person owes you on a trip (positive), or what you owe them (negative). */
export interface PersonBalance {
  person: Pick<Member, 'name' | 'phone' | 'email'>;
  amount: Paise;
}

/** Your side of a trip's settle-up plan. */
export interface TripBalance {
  key: Trip['key'];
  name: string;
  currency: Currency;
  /** Empty when you're settled up; null when `me` is no longer on the trip. */
  people: PersonBalance[] | null;
}
