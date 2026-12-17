import { fmt } from '../../../shared/money';
import { groupByDate, memberName } from '../../lib/trip';
import { dayLabel } from '../../lib/util';
import type { Entry, MemberId, SplitType, Trip } from '../../../shared/types';

const SPLIT_LABEL: Record<SplitType, string> = { equal: 'equally', exact: 'by amounts', percent: 'by %', shares: 'by shares' };

interface Props {
  trip: Trip;
  entries: Entry[];
  me: MemberId | null;
  /** Entries still on their way to the server. */
  savingIds: ReadonlySet<string>;
  onOpen: (entry: Entry) => void;
  onAddExpense: () => void;
}

/** Expenses and payments, newest first, grouped by day. */
export default function ExpensesTab({ trip, entries, me, savingIds, onOpen, onAddExpense }: Props) {
  const cur = trip.currency;
  const nameOf = (id: MemberId) => memberName(trip.members, id);

  if (!entries.length) {
    return (
      <div className="empty">
        <h2>Nothing added yet</h2>
        <p className="muted">Add the first cost of the trip: tickets, the hotel, the cab from the station.</p>
        <button className="btn primary" onClick={onAddExpense}>
          Add expense
        </button>
      </div>
    );
  }

  return groupByDate(entries).map((g) => (
    <div className="day" key={g.date}>
      <h3>{dayLabel(g.date)}</h3>
      <div className="list">
        {g.items.map((e) =>
          e.kind === 'payment' ? (
            <button key={e.id} className="row payment" onClick={() => onOpen(e)}>
              <div className="r-main">
                <span className="r-title">
                  <span className="tag">Paid</span>
                  {nameOf(e.from)} → {nameOf(e.to)}
                </span>
                {e.note && <span className="r-sub">{e.note}</span>}
              </div>
              <div className="r-amt">
                <span className="amt">{fmt(e.amount, cur)}</span>
                {savingIds.has(e.id) && <span className="r-sub">Saving…</span>}
              </div>
            </button>
          ) : (
            <button key={e.id} className="row" onClick={() => onOpen(e)}>
              <div className="r-main">
                <span className="r-title">{e.desc}</span>
                <span className="r-sub">
                  {nameOf(e.paidBy)} paid · split {SPLIT_LABEL[e.split.type]} between {Object.keys(e.shares).length}
                </span>
              </div>
              <div className="r-amt">
                <span className="amt">{fmt(e.amount, cur)}</span>
                {savingIds.has(e.id) ? (
                  <span className="r-sub">Saving…</span>
                ) : me && e.shares[me] ? (
                  <span className="r-sub">your share {fmt(e.shares[me], cur)}</span>
                ) : null}
              </div>
            </button>
          ),
        )}
      </div>
    </div>
  ));
}
