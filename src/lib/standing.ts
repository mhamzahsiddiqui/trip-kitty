// Pure helpers for the home page: combine your balances on every trip into one picture per person.
import { waNumber } from '../../shared/money';
import type { Currency, Paise, PersonBalance, TripBalance } from '../../shared/types';

/** An amount per currency. Currencies are never added together: there are no exchange rates here. */
export type Amounts = { currency: Currency; amount: Paise }[];

export interface PersonTrip {
  key: string;
  trip: string;
  currency: Currency;
  /** Positive = they owe you, negative = you owe them. */
  amount: Paise;
}

export interface PersonStanding {
  name: string;
  overall: Amounts;
  trips: PersonTrip[];
}

export interface Standing {
  getBack: Amounts;
  owe: Amounts;
  people: PersonStanding[];
}

type Contact = PersonBalance['person'];
interface Group {
  contacts: Contact[];
  trips: PersonTrip[];
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const differ = (a: string, b: string) => a !== '' && b !== '' && a !== b;
const hasContact = (p: Contact) => Boolean(p.phone || p.email);

/** Two people on one trip are never the same person, and neither are two with different phones or emails. */
const couldBe = (group: Group, person: Contact, tripKey: string) =>
  group.trips.every((t) => t.key !== tripKey) &&
  group.contacts.every((c) => !differ(waNumber(c.phone), waNumber(person.phone)) && !differ(c.email.toLowerCase(), person.email.toLowerCase()));

function sumByCurrency(items: readonly { currency: Currency; amount: Paise }[]): Amounts {
  const sums = new Map<Currency, Paise>();
  for (const { currency, amount } of items) sums.set(currency, (sums.get(currency) ?? 0) + amount);
  return [...sums].map(([currency, amount]) => ({ currency, amount }));
}

const largest = (p: PersonStanding) => Math.max(...p.overall.map((o) => Math.abs(o.amount)));

/**
 * Each trip has its own member list, so people are matched across trips by full name.
 * When a name could belong to more than one person, it is kept separate rather than guessed.
 */
export function standingAcross(trips: readonly TripBalance[]): Standing {
  const found = trips.flatMap((t) =>
    (t.people ?? []).map(({ person, amount }) => ({ person, line: { key: t.key, trip: t.name, currency: t.currency, amount } satisfies PersonTrip })),
  );
  // People with a phone or email first: they are the ones that can tell two namesakes apart.
  found.sort((a, b) => Number(hasContact(b.person)) - Number(hasContact(a.person)));

  const byName = new Map<string, Group[]>();
  for (const { person, line } of found) {
    const groups = byName.get(nameKey(person.name)) ?? [];
    byName.set(nameKey(person.name), groups);
    const [match, ...others] = groups.filter((g) => couldBe(g, person, line.key));
    if (match && !others.length) {
      match.contacts.push(person);
      match.trips.push(line);
    } else {
      groups.push({ contacts: [person], trips: [line] });
    }
  }

  const people = [...byName.values()].flat().map(({ contacts, trips: lines }) => ({
    name: contacts[0]?.name.trim() ?? '',
    overall: sumByCurrency(lines),
    trips: lines.sort((a, b) => b.amount - a.amount),
  }));
  people.sort((a, b) => largest(b) - largest(a));

  const lines = found.map((f) => f.line);
  return {
    getBack: sumByCurrency(lines.filter((l) => l.amount > 0)),
    owe: sumByCurrency(lines.filter((l) => l.amount < 0).map((l) => ({ ...l, amount: -l.amount }))),
    people,
  };
}
