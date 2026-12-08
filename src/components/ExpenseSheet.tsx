import { useMemo, useState, type FormEvent } from 'react';
import Sheet from './Sheet';
import ConfirmButton from './ConfirmButton';
import { computeShares, fmt, parseMoney, type ShareResult } from '../../shared/money';
import type { Expense, ExpenseInput, MemberId, Split, SplitType, Trip } from '../../shared/types';
import { today } from '../lib/util';

const SPLITS: [SplitType, string][] = [
  ['equal', 'Equally'],
  ['exact', 'Exact'],
  ['percent', '%'],
  ['shares', 'Shares'],
];

interface Props {
  trip: Trip;
  entry?: Expense | undefined;
  defaultPayer?: MemberId | null;
  /** Resolves to an error message, or null when saved. */
  onSave: (expense: ExpenseInput) => Promise<string | null>;
  onDelete: () => void;
  onClose: () => void;
}

export default function ExpenseSheet({ trip, entry, defaultPayer, onSave, onDelete, onClose }: Props) {
  const ms = trip.members;
  const [desc, setDesc] = useState(entry?.desc || '');
  const [amountStr, setAmountStr] = useState(entry ? String(entry.amount / 100) : '');
  const [date, setDate] = useState(entry?.date || today());
  const [paidBy, setPaidBy] = useState<MemberId>(entry?.paidBy || defaultPayer || ms[0]?.id || '');
  const [type, setType] = useState<SplitType>(entry?.split.type ?? 'equal');
  const [include, setInclude] = useState<Split['include']>(
    entry?.split.include ?? Object.fromEntries((entry ? Object.keys(entry.shares) : ms.map((m) => m.id)).map((id) => [id, true])),
  );
  const [vals, setVals] = useState<Split['vals']>(entry?.split.vals ?? {});
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');

  const amount = parseMoney(amountStr);
  const result = useMemo<ShareResult>(() => {
    if (amount === null || amount === 0) return { error: 'Enter the amount' };
    if (Number.isNaN(amount)) return { error: 'Amount should be a number, like 1250 or 1250.50' };
    return computeShares({ amount, split: { type, include, vals } }, ms, trip.currency);
  }, [amount, type, include, vals, ms, trip.currency]);

  const error = result.error || (!desc.trim() ? 'Add a description' : '');
  const count = Object.keys(result.shares ?? {}).length;
  const shareOf = (id: MemberId) => result.shares?.[id] ?? 0;
  const unit = type === 'exact' ? (trip.currency === 'INR' ? '₹' : '') : type === 'percent' ? '%' : '×';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (error || amount === null) return;
    setSaving(true);
    const err = await onSave({ kind: 'expense', desc, amount, paidBy, date, split: { type, include, vals } });
    if (err) {
      setServerError(err);
      setSaving(false);
    }
  }

  return (
    <Sheet title={entry ? 'Edit expense' : 'Add expense'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <label className="field">
          <span>What was it for?</span>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Dinner at the beach shack" maxLength={80} autoFocus={!entry} />
        </label>
        <div className="grid2">
          <label className="field">
            <span>Amount ({trip.currency})</span>
            <input inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} placeholder="0" />
          </label>
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <label className="field">
          <span>Paid by</span>
          <select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {ms.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>Split</span>
          <div className="seg">
            {SPLITS.map(([k, l]) => (
              <button type="button" key={k} className="seg-btn" aria-pressed={type === k} onClick={() => setType(k)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="split-rows">
          {ms.map((m) =>
            type === 'equal' ? (
              <label className="srow" key={m.id}>
                <input type="checkbox" checked={!!include[m.id]} onChange={(e) => setInclude((x) => ({ ...x, [m.id]: e.target.checked }))} />
                <span className="sname">{m.name}</span>
                <span className="sval num">{shareOf(m.id) ? fmt(shareOf(m.id), trip.currency) : '–'}</span>
              </label>
            ) : (
              <div className="srow vals" key={m.id}>
                <label className="sname" htmlFor={`v-${m.id}`}>
                  {m.name}
                </label>
                <span className="sinput">
                  <input
                    id={`v-${m.id}`}
                    inputMode="decimal"
                    value={vals[m.id] ?? ''}
                    onChange={(e) => setVals((x) => ({ ...x, [m.id]: e.target.value }))}
                    placeholder="0"
                  />
                  <em>{unit}</em>
                </span>
                <span className="sval num">{type !== 'exact' && shareOf(m.id) ? fmt(shareOf(m.id), trip.currency) : ''}</span>
              </div>
            ),
          )}
        </div>
        <p className={`status ${error || serverError ? 'bad' : 'good'}`}>
          {serverError || error || `${fmt(result.amount ?? 0, trip.currency)} split between ${count} ${count === 1 ? 'person' : 'people'}`}
        </p>
        <div className="sheet-actions">
          {entry && <ConfirmButton onConfirm={onDelete}>Delete</ConfirmButton>}
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={!!error || saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
