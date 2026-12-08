import type { Member, MemberId, Trip } from '../../../shared/types';

interface Props {
  trip: Trip;
  me: MemberId | null;
  onShareLink: () => void;
  onAddPerson: () => void;
  onInvite: (member: Member) => void;
  onEdit: (member: Member) => void;
  onEditTrip: () => void;
  onDeleteTrip: () => void;
}

/** The people on the trip with their contact details, plus trip settings. */
export default function PeopleTab({ trip, me, onShareLink, onAddPerson, onInvite, onEdit, onEditTrip, onDeleteTrip }: Props) {
  return (
    <>
      <div className="section-head">
        <h3>On this trip</h3>
        <div className="settle-actions">
          <button className="btn ghost small" onClick={onShareLink}>
            Share link
          </button>
          <button className="btn ghost small" onClick={onAddPerson}>
            Add person
          </button>
        </div>
      </div>
      <div className="list">
        {trip.members.map((m) => (
          <div className="person" key={m.id}>
            <span className="person-name">
              {m.name}
              {m.id === me && <span className="you">you</span>}
            </span>
            <div className="settle-actions">
              {m.id !== me && (
                <button className="btn ghost small" onClick={() => onInvite(m)}>
                  Invite
                </button>
              )}
              <button className="btn ghost small" onClick={() => onEdit(m)}>
                Edit
              </button>
            </div>
            <div className="contact" style={{ gridColumn: '1 / -1' }}>
              <span>{m.phone || <span className="missing">No mobile</span>}</span>
              <span>{m.email || <span className="missing">No email</span>}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="danger-zone">
        <button className="btn ghost small" onClick={onEditTrip}>
          Rename trip or change currency
        </button>
        <button className="btn danger-ghost small" onClick={onDeleteTrip}>
          Delete trip for everyone
        </button>
      </div>
    </>
  );
}
