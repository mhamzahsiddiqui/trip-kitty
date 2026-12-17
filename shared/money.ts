// Money maths shared by the React app and the Node.js API.
// All amounts are integers in the smallest unit (paise for INR) to avoid rounding errors.
import type { Member, MemberId, Paise, Shares, Split, Transfer } from './types';

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'THB', 'SGD', 'MYR', 'IDR', 'LKR', 'NPR', 'VND', 'JPY', 'AUD'] as const;
export const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares'] as const;

/** Largest percentage or share value accepted. Far beyond real use, but stops `amount * value` overflowing. */
const MAX_WEIGHT = 1e9;

export interface ShareResult {
  amount?: Paise;
  shares?: Shares;
  error?: string;
}

/** The parts of an entry that move money. Full `Entry` objects satisfy this. */
export type LedgerEntry =
  { kind: 'payment'; from: MemberId; to: MemberId; amount: Paise } | { kind: 'expense'; paidBy: MemberId; amount: Paise; shares?: Shares };

interface Weight {
  id: MemberId;
  w: number;
}

export function fmt(paise: Paise, currency = 'INR'): string {
  const abs = Math.abs(paise);
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-GB', {
      style: 'currency',
      currency,
      minimumFractionDigits: abs % 100 ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(abs / 100);
  } catch {
    return `${currency} ${(abs / 100).toFixed(2)}`;
  }
}

/** "1,250.50" -> 125050. Empty -> null. Invalid or negative -> NaN. */
export function parseMoney(input: string | number | null | undefined): Paise | null {
  const t = String(input ?? '')
    .replace(/,/g, '')
    .trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Math.round(n * 100);
}

/** Split `total` across weights, handing leftover paise to the largest remainders. */
export function splitAmount(total: Paise, weights: Weight[]): Shares {
  const sum = weights.reduce((a, b) => a + b.w, 0);
  let assigned = 0;
  const parts = weights.map((x) => {
    const exact = (total * x.w) / sum;
    const fl = Math.floor(exact);
    assigned += fl;
    return { id: x.id, fl, rem: exact - fl };
  });
  let left = total - assigned;
  parts.sort((a, b) => b.rem - a.rem);
  const out: Shares = {};
  for (const p of parts) {
    out[p.id] = p.fl + (left > 0 ? 1 : 0);
    if (left > 0) left--;
  }
  return out;
}

/**
 * Work out each person's share of an expense.
 * split = { type, include: {memberId: bool}, vals: {memberId: string|number} }
 * Returns { amount, shares } or { error } (plus partial data for live previews).
 */
export function computeShares(
  { amount, split }: { amount: Paise; split?: Partial<Split> },
  members: readonly Pick<Member, 'id' | 'name'>[],
  currency = 'INR',
): ShareResult {
  if (!Number.isInteger(amount) || amount <= 0) return { error: 'Enter the amount' };
  const type = split?.type ?? 'equal';
  const include = split?.include ?? {};
  const vals = split?.vals ?? {};

  if (type === 'equal') {
    const ids = members.filter((m) => include[m.id]).map((m) => m.id);
    if (!ids.length) return { amount, error: 'Pick at least one person to split with' };
    return {
      amount,
      shares: splitAmount(
        amount,
        ids.map((id) => ({ id, w: 1 })),
      ),
    };
  }

  if (type === 'exact') {
    const shares: Shares = {};
    let sum = 0;
    for (const m of members) {
      const p = parseMoney(vals[m.id]);
      if (p === null) continue;
      if (Number.isNaN(p)) return { amount, error: `Check the amount for ${m.name}` };
      if (p > 0) {
        shares[m.id] = p;
        sum += p;
      }
    }
    const diff = amount - sum;
    if (diff > 0) return { amount, shares, error: `${fmt(diff, currency)} still to assign` };
    if (diff < 0) return { amount, shares, error: `${fmt(-diff, currency)} more than the total` };
    return { amount, shares };
  }

  const weights: Weight[] = [];
  let total = 0;
  for (const m of members) {
    const t = String(vals[m.id] ?? '').trim();
    if (!t) continue;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || n > MAX_WEIGHT) return { amount, error: `Check the value for ${m.name}` };
    if (n > 0) {
      weights.push({ id: m.id, w: n });
      total += n;
    }
  }
  if (!weights.length) {
    return { amount, error: type === 'percent' ? 'Enter a percentage for each person' : 'Give at least one person a share' };
  }
  if (type === 'percent' && Math.abs(total - 100) > 0.001) {
    return {
      amount,
      shares: splitAmount(Math.round((amount * total) / 100), weights),
      error: `Adds up to ${+total.toFixed(2)}%. It needs to be 100%.`,
    };
  }
  return { amount, shares: splitAmount(amount, weights) };
}

export interface Balances {
  /** Positive = gets money back, negative = owes. */
  net: Record<MemberId, Paise>;
  /** Each person's share of all expenses. */
  share: Record<MemberId, Paise>;
  /** What each person paid for expenses (payments between people excluded). */
  paid: Record<MemberId, Paise>;
  /** Total spent on expenses. */
  total: Paise;
}

/** Net position per member: positive = gets money back, negative = owes. */
export function balances(members: readonly Pick<Member, 'id'>[], entries: readonly LedgerEntry[]): Balances {
  const net: Record<MemberId, Paise> = {};
  const share: Record<MemberId, Paise> = {};
  const paid: Record<MemberId, Paise> = {};
  let total = 0;
  for (const m of members) {
    net[m.id] = 0;
    share[m.id] = 0;
    paid[m.id] = 0;
  }
  for (const e of entries) {
    if (e.kind === 'payment') {
      net[e.from] = (net[e.from] ?? 0) + e.amount;
      net[e.to] = (net[e.to] ?? 0) - e.amount;
    } else {
      total += e.amount;
      net[e.paidBy] = (net[e.paidBy] ?? 0) + e.amount;
      paid[e.paidBy] = (paid[e.paidBy] ?? 0) + e.amount;
      for (const [id, p] of Object.entries(e.shares ?? {})) {
        net[id] = (net[id] ?? 0) - p;
        share[id] = (share[id] ?? 0) + p;
      }
    }
  }
  return { net, share, paid, total };
}

/**
 * Settle-up plan: sort debtors and creditors largest first, then pay down the two lists in order.
 * At most n−1 payments for n people, but not always the fewest possible: finding that minimum is NP-hard.
 */
export function settlePlan(net: Record<MemberId, Paise>): Transfer[] {
  const cred: Weight[] = [];
  const debt: Weight[] = [];
  for (const [id, v] of Object.entries(net)) {
    if (v > 0) cred.push({ id, w: v });
    else if (v < 0) debt.push({ id, w: -v });
  }
  cred.sort((a, b) => b.w - a.w);
  debt.sort((a, b) => b.w - a.w);
  const out: Transfer[] = [];
  let i = 0;
  let j = 0;
  let d = debt[i];
  let c = cred[j];
  while (d && c) {
    const x = Math.min(d.w, c.w);
    if (x > 0) out.push({ from: d.id, to: c.id, amount: x });
    d.w -= x;
    c.w -= x;
    if (d.w === 0) d = debt[++i];
    if (c.w === 0) c = cred[++j];
  }
  return out;
}

/** WhatsApp wants digits with country code. Indian 10-digit numbers get 91 added. */
export function waNumber(phone: string | null | undefined): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d;
}
