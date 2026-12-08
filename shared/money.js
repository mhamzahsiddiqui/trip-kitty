// Money maths shared by the React app and the Node.js API.
// All amounts are integers in the smallest unit (paise for INR) to avoid rounding errors.

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'THB', 'SGD', 'MYR', 'IDR', 'LKR', 'NPR', 'VND', 'JPY', 'AUD'];
export const SPLIT_TYPES = ['equal', 'exact', 'percent', 'shares'];

export function fmt(paise, currency = 'INR') {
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
export function parseMoney(input) {
  const t = String(input ?? '').replace(/,/g, '').trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Math.round(n * 100);
}

/** Split `total` across weights, handing leftover paise to the largest remainders. */
export function splitAmount(total, weights) {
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
  const out = {};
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
export function computeShares({ amount, split }, members, currency = 'INR') {
  if (!Number.isInteger(amount) || amount <= 0) return { error: 'Enter the amount' };
  const type = split?.type || 'equal';
  const include = split?.include || {};
  const vals = split?.vals || {};

  if (type === 'equal') {
    const ids = members.filter((m) => include[m.id]).map((m) => m.id);
    if (!ids.length) return { amount, error: 'Pick at least one person to split with' };
    return { amount, shares: splitAmount(amount, ids.map((id) => ({ id, w: 1 }))) };
  }

  if (type === 'exact') {
    const shares = {};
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

  if (type !== 'percent' && type !== 'shares') return { amount, error: 'Unknown split type' };
  const weights = [];
  let total = 0;
  for (const m of members) {
    const t = String(vals[m.id] ?? '').trim();
    if (!t) continue;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) return { amount, error: `Check the value for ${m.name}` };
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

/** Net position per member: positive = gets money back, negative = owes. */
export function balances(members, entries) {
  const net = {};
  const share = {};
  const paid = {};
  let total = 0;
  for (const m of members) {
    net[m.id] = 0;
    share[m.id] = 0;
    paid[m.id] = 0;
  }
  for (const e of entries) {
    if (e.kind === 'payment') {
      net[e.from] = (net[e.from] || 0) + e.amount;
      net[e.to] = (net[e.to] || 0) - e.amount;
    } else {
      total += e.amount;
      net[e.paidBy] = (net[e.paidBy] || 0) + e.amount;
      paid[e.paidBy] = (paid[e.paidBy] || 0) + e.amount;
      for (const [id, p] of Object.entries(e.shares || {})) {
        net[id] = (net[id] || 0) - p;
        share[id] = (share[id] || 0) + p;
      }
    }
  }
  return { net, share, paid, total };
}

/** Fewest-payments settle-up: biggest debtor pays biggest creditor, repeat. */
export function settlePlan(net) {
  const cred = [];
  const debt = [];
  for (const [id, v] of Object.entries(net)) {
    if (v > 0) cred.push({ id, v });
    else if (v < 0) debt.push({ id, v: -v });
  }
  cred.sort((a, b) => b.v - a.v);
  debt.sort((a, b) => b.v - a.v);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].v, cred[j].v);
    if (x > 0) out.push({ from: debt[i].id, to: cred[j].id, amount: x });
    debt[i].v -= x;
    cred[j].v -= x;
    if (debt[i].v === 0) i++;
    if (cred[j].v === 0) j++;
  }
  return out;
}

/** WhatsApp wants digits with country code. Indian 10-digit numbers get 91 added. */
export function waNumber(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d[0] === '0') d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d;
}
