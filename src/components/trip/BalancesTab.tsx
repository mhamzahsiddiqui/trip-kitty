import { fmt, type Balances } from '../../../shared/money';
import { memberName } from '../../lib/trip';
import { firstName } from '../../lib/util';
import type { MemberId, Transfer, Trip } from '../../../shared/types';

interface Props {
  trip: Trip;
  me: MemberId | null;
  totals: Balances;
  plan: Transfer[];
  onShareSummary: () => void;
  onRemind: (debtorId: MemberId) => void;
  onMarkPaid: (payment: Transfer) => void;
}

/** Who's up and down, and the suggested payments to settle everyone. */
export default function BalancesTab({ trip, me, totals, plan, onShareSummary, onRemind, onMarkPaid }: Props) {
  const cur = trip.currency;
  const nameOf = (id: MemberId) => memberName(trip.members, id);
  const maxNet = Math.max(1, ...Object.values(totals.net).map(Math.abs));

  return (
    <>
      <h3>Who's up, who's down</h3>
      <div className="list">
        {trip.members.map((m) => {
          const v = totals.net[m.id] ?? 0;
          const cls = v > 0 ? 'owed' : v < 0 ? 'owe' : 'zero';
          return (
            <div className="bal" key={m.id}>
              <span className="bal-name">
                {m.name}
                {m.id === me && <span className="you">you</span>}
              </span>
              <span className={`bal-val num ${cls}`}>{v > 0 ? `gets back ${fmt(v, cur)}` : v < 0 ? `owes ${fmt(v, cur)}` : 'settled up'}</span>
              <div className="track" aria-hidden="true">
                {v !== 0 && <i className={cls} style={{ width: `${(Math.abs(v) / maxNet) * 50}%` }} />}
              </div>
              <span className="bal-sub">
                Paid {fmt(totals.paid[m.id] ?? 0, cur)} · their share {fmt(totals.share[m.id] ?? 0, cur)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="section">
        <div className="section-head">
          <h3>Suggested payments</h3>
          {plan.length > 0 && (
            <button className="btn ghost small" onClick={onShareSummary}>
              Share summary
            </button>
          )}
        </div>
        <div className="list">
          {plan.length ? (
            plan.map((p) => (
              <div className="settle" key={`${p.from}-${p.to}`}>
                <div className="settle-text">
                  <b>{nameOf(p.from)}</b> pays <b>{nameOf(p.to)}</b>
                  <br />
                  <span className="amt">{fmt(p.amount, cur)}</span>
                </div>
                <div className="settle-actions">
                  <button className="btn ghost small" onClick={() => onRemind(p.from)}>
                    Remind {firstName(nameOf(p.from))}
                  </button>
                  <button className="btn primary small" onClick={() => onMarkPaid(p)}>
                    Mark as paid
                  </button>
                </div>
              </div>
            ))
          ) : (
            <div className="settle">
              <span className="muted">Everyone is settled up. Nothing to pay.</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
