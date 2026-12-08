import { fmt } from '../../../shared/money';
import type { Currency, Member, MemberId, Paise } from '../../../shared/types';

interface Props {
  members: Member[];
  me: MemberId | null;
  net: Record<MemberId, Paise>;
  currency: Currency;
  onChoose: (id: MemberId | null) => void;
}

/** "Which one is you?" picker, plus your own balance at a glance. */
export default function MeBar({ members, me, net, currency, onChoose }: Props) {
  const mine = me ? net[me] : undefined;
  return (
    <div className={`me-bar${me ? '' : ' ask'}`}>
      <label htmlFor="me-select">{me ? 'You are' : 'Which one is you?'}</label>
      <select id="me-select" value={me || ''} onChange={(e) => onChoose(e.target.value || null)}>
        <option value="">Choose…</option>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </select>
      {mine !== undefined && (
        <span className={`num ${mine > 0 ? 'bal-val owed' : mine < 0 ? 'bal-val owe' : 'muted'}`}>
          {mine > 0 ? `You get back ${fmt(mine, currency)}` : mine < 0 ? `You owe ${fmt(mine, currency)}` : "You're settled up"}
        </span>
      )}
    </div>
  );
}
