import { fmt } from '../../../shared/money';
import type { Paise, Trip } from '../../../shared/types';

interface Props {
  trip: Trip;
  total: Paise;
  expenseCount: number;
  paymentsToSettle: number;
  onDelete: () => void;
  onRecordPayment: () => void;
  onAddExpense: () => void;
}

export default function TripSummary({ trip, total, expenseCount, paymentsToSettle, onDelete, onRecordPayment, onAddExpense }: Props) {
  return (
    <>
      <section className="trip-head">
        <div>
          <span className="eyebrow">
            {trip.currency} · {trip.members.length} people
          </span>
          <h1>{trip.name}</h1>
        </div>
        <div className="head-actions">
          <button className="btn ghost danger-text" onClick={onDelete}>
            Delete trip
          </button>
          <button className="btn ghost" onClick={onRecordPayment}>
            Record payment
          </button>
          <button className="btn primary" onClick={onAddExpense}>
            Add expense
          </button>
        </div>
      </section>

      <div className="strip">
        <div>
          <span className="eyebrow">Total spent</span>
          <span className="amt">{fmt(total, trip.currency)}</span>
        </div>
        <div>
          <span className="eyebrow">Expenses</span>
          <span className="amt">{expenseCount}</span>
        </div>
        <div>
          <span className="eyebrow">Status</span>
          {paymentsToSettle ? (
            <span className="pill due">
              {paymentsToSettle} payment{paymentsToSettle > 1 ? 's' : ''} to settle
            </span>
          ) : (
            <span className="pill ok">All settled</span>
          )}
        </div>
      </div>
    </>
  );
}
