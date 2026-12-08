import { useState, type FormEvent } from 'react';
import Sheet from './Sheet';
import ConfirmButton from './ConfirmButton';
import { parseMoney } from '../../shared/money';
import { today } from '../lib/util';
import type { MemberId, Payment, PaymentInput, Transfer, Trip } from '../../shared/types';

interface Props {
  trip: Trip;
  entry?: Payment | undefined;
  /** Pre-fills a suggested settle-up payment. */
  preset?: Transfer | undefined;
  /** Resolves to an error message, or null when saved. */
  onSave: (payment: PaymentInput) => Promise<string | null>;
  onDelete: () => void;
  onClose: () => void;
}

export default function PaymentSheet({ trip, entry, preset, onSave, onDelete, onClose }: Props) {
  const ms = trip.members;
  const start = entry || preset || { from: ms[0]?.id ?? '', to: ms[1]?.id ?? '', amount: 0 };
  const [from, setFrom] = useState<MemberId>(start.from);
  const [to, setTo] = useState<MemberId>(start.to);
  const [amountStr, setAmountStr] = useState(start.amount ? String(start.amount / 100) : '');
  const [date, setDate] = useState(entry?.date || today());
  const [note, setNote] = useState(entry?.note || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const amount = parseMoney(amountStr);
    if (from === to) return setError('Pick two different people.');
    if (!amount || Number.isNaN(amount)) return setError('Enter the amount paid.');
    setSaving(true);
    const err = await onSave({ kind: 'payment', from, to, amount, date, note });
    if (err) {
      setError(err);
      setSaving(false);
    }
  }

  const select = (value: MemberId, set: (id: MemberId) => void) => (
    <select value={value} onChange={(e) => set(e.target.value)}>
      {ms.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </select>
  );

  return (
    <Sheet title={entry ? 'Edit payment' : 'Record a payment'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="grid2">
          <label className="field">
            <span>Who paid</span>
            {select(from, setFrom)}
          </label>
          <label className="field">
            <span>To</span>
            {select(to, setTo)}
          </label>
        </div>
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
          <span>Note (optional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Paid on GPay" maxLength={60} />
        </label>
        <p className="status bad">{error}</p>
        <div className="sheet-actions">
          {entry && <ConfirmButton onConfirm={onDelete}>Delete</ConfirmButton>}
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            Save payment
          </button>
        </div>
      </form>
    </Sheet>
  );
}
