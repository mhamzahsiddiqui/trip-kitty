import { useState } from 'react';
import Sheet from './Sheet';
import { CURRENCIES } from '../../shared/money';
import type { Currency, Trip } from '../../shared/types';

interface Props {
  trip: Trip;
  /** Resolves to true when saved. */
  onSave: (patch: { name: string; currency: Currency }) => Promise<boolean>;
  onClose: () => void;
}

export default function TripSettingsSheet({ trip, onSave, onClose }: Props) {
  const [name, setName] = useState(trip.name);
  const [currency, setCurrency] = useState(trip.currency);
  const [saving, setSaving] = useState(false);
  return (
    <Sheet title="Trip details" onClose={onClose}>
      <form
        className="form"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setSaving(true);
          if (!(await onSave({ name, currency }))) setSaving(false);
        }}
      >
        <label className="field">
          <span>Trip name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        <label className="field">
          <span>Currency</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <p className="hint">Changing currency only changes the symbol. Amounts are not converted.</p>
        <div className="sheet-actions">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
