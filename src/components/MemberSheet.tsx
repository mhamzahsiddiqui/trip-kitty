import { useState, type ChangeEvent, type FormEvent } from 'react';
import Sheet from './Sheet';
import ConfirmButton from './ConfirmButton';
import type { Member, MemberInput } from '../../shared/types';

interface Props {
  member?: Member | undefined;
  /** What was typed in an earlier save that failed. */
  draft?: MemberInput | undefined;
  /** The person has expenses or payments, so can't be removed. */
  used?: boolean;
  /** Resolves to an error message, or null when saved. */
  onSave: (member: MemberInput) => Promise<string | null>;
  onRemove: () => void;
  onClose: () => void;
}

export default function MemberSheet({ member, draft, used, onSave, onRemove, onClose }: Props) {
  const start = draft ?? member;
  const [form, setForm] = useState<MemberInput>({ name: start?.name || '', phone: start?.phone || '', email: start?.email || '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof MemberInput) => (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError('Enter a name.');
    if (form.email && !/^\S+@\S+\.\S+$/.test(form.email)) return setError('Check the email address.');
    setSaving(true);
    const err = await onSave(form);
    if (err) {
      setError(err);
      setSaving(false);
    }
  }

  return (
    <Sheet title={member ? `Edit ${member.name}` : 'Add person'} onClose={onClose}>
      <form className="form" onSubmit={submit} noValidate>
        <label className="field">
          <span>Name</span>
          <input value={form.name} onChange={set('name')} maxLength={40} autoFocus={!member} />
        </label>
        <div className="grid2">
          <label className="field">
            <span>Mobile (WhatsApp / SMS)</span>
            <input type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} placeholder="98765 43210" />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="email" value={form.email} onChange={set('email')} placeholder="name@mail.com" />
          </label>
        </div>
        <p className="hint">Indian 10-digit numbers get +91 added for WhatsApp. For other countries, include the country code.</p>
        <p className="status bad">{error}</p>
        <div className="sheet-actions">
          {member && (used ? <span className="hint">Has expenses, so can't be removed.</span> : <ConfirmButton onConfirm={onRemove}>Remove</ConfirmButton>)}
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
