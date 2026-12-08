import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import Sheet from './Sheet';
import { CURRENCIES } from '../../shared/money';
import { api, errorMessage } from '../api';
import { rememberTrip, setMe } from '../lib/local';
import { useToast } from './toast-context';

import type { Currency, MemberInput } from '../../shared/types';

const blank = (): MemberInput => ({ name: '', phone: '', email: '' });

export default function NewTripSheet({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<Currency>('INR');
  const [people, setPeople] = useState([blank(), blank()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const setPerson = (i: number, field: keyof MemberInput, value: string) => setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, [field]: value } : p)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const filled = people.filter((p) => p.name.trim());
    if (!name.trim()) return setError('Give the trip a name.');
    if (filled.length < 2) return setError('Add at least two people to split with.');
    setSaving(true);
    setError('');
    try {
      const { trip } = await api.createTrip({ name, currency, members: filled });
      rememberTrip(trip);
      setMe(trip.key, trip.members[0]?.id ?? null); // first person is "you"
      toast('Trip created');
      nav(`/t/${trip.key}`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <Sheet title="New trip" onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="grid2">
          <label className="field">
            <span>Trip name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Goa, Dec 2026" maxLength={60} autoFocus />
          </label>
          <label className="field">
            <span>Currency</span>
            <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="field">
          <span>Who's going?</span>
          <p className="hint">Person 1 is you. Mobile and email are optional, and are used for invites and payment reminders.</p>
        </div>
        {people.map((p, i) => (
          <div className="prow" key={i}>
            <div className="prow-head">
              <span className="eyebrow">{i === 0 ? 'You' : `Person ${i + 1}`}</span>
              {people.length > 2 && i > 0 && (
                <button type="button" className="link-btn danger" onClick={() => setPeople((ps) => ps.filter((_, j) => j !== i))}>
                  Remove
                </button>
              )}
            </div>
            <div className="grid3">
              <label className="field g-name">
                <span>Name</span>
                <input
                  value={p.name}
                  onChange={(e) => setPerson(i, 'name', e.target.value)}
                  placeholder={i === 0 ? 'Your name' : "Friend's name"}
                  maxLength={40}
                />
              </label>
              <label className="field">
                <span>Mobile</span>
                <input type="tel" inputMode="tel" value={p.phone} onChange={(e) => setPerson(i, 'phone', e.target.value)} placeholder="98765 43210" />
              </label>
              <label className="field">
                <span>Email</span>
                <input type="email" value={p.email} onChange={(e) => setPerson(i, 'email', e.target.value)} placeholder="name@mail.com" />
              </label>
            </div>
          </div>
        ))}
        <button type="button" className="link-btn" onClick={() => setPeople((ps) => [...ps, blank()])}>
          + Add another person
        </button>
        <p className="status bad">{error}</p>
        <div className="sheet-actions">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Creating…' : 'Create trip'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
