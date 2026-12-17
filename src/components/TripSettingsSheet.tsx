import { useState } from 'react';
import Sheet from './Sheet';
import { CURRENCIES } from '../../shared/money';
import type { Currency, Trip } from '../../shared/types';

interface TripDetails {
  name: string;
  currency: Currency;
}
interface Props {
  trip: Trip;
  /** What was typed in an earlier save that failed. */
  draft?: TripDetails | undefined;
  onSave: (details: TripDetails) => void;
  onClose: () => void;
}

export default function TripSettingsSheet({ trip, draft, onSave, onClose }: Props) {
  const [name, setName] = useState(draft?.name ?? trip.name);
  const [currency, setCurrency] = useState(draft?.currency ?? trip.currency);
  return (
    <Sheet title="Trip details" onClose={onClose}>
      <form
        className="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave({ name: name.trim(), currency });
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
          <button type="submit" className="btn primary">
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
