import { useState } from 'react';
import { Link } from 'react-router-dom';
import NewTripSheet from '../components/NewTripSheet';
import DeleteTripSheet from '../components/DeleteTripSheet';
import StandingSection from '../components/StandingSection';
import { recentTrips, type RecentTrip } from '../lib/local';
import { firstName } from '../lib/util';

export default function Home() {
  const [creating, setCreating] = useState(false);
  const [trips, setTrips] = useState(recentTrips);
  const [deleting, setDeleting] = useState<RecentTrip | null>(null);
  return (
    <>
      <section className="intro">
        <div>
          <h1>Your trips</h1>
          <p className="muted">Add what everyone paid, and Trip Kitty works out who owes whom and how to settle up in a few payments.</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>
          New trip
        </button>
      </section>

      {trips.length > 0 && <StandingSection trips={trips} />}

      {trips.length ? (
        <div className="tickets">
          {trips.map((t) => (
            <div key={t.key} className="ticket-wrap">
              <Link to={`/t/${t.key}`} className="ticket">
                <div className="t-main">
                  <span className="eyebrow">
                    {t.currency} · opened {new Date(t.seenAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </span>
                  <span className="t-name">{t.name}</span>
                  <span className="t-people">{t.people.map(firstName).join(', ')}</span>
                </div>
                <div className="t-stub">
                  <span className="t-count">{t.people.length}</span>
                  <span className="eyebrow">people</span>
                </div>
              </Link>
              <button type="button" className="ticket-delete" aria-label={`Delete ${t.name}`} title="Delete trip" onClick={() => setDeleting(t)}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 9Zm4 2v8h2v-8h-2Zm4 0v8h2v-8h-2Z" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">
          <h2>No trips yet</h2>
          <p className="muted">Start one for your next getaway. Each trip gets its own private link to share with your friends, so nobody needs an account.</p>
          <button className="btn primary" onClick={() => setCreating(true)}>
            Create your first trip
          </button>
        </div>
      )}
      <p className="hint" style={{ marginTop: 20 }}>
        Trips you open on this device appear here. Got a link from a friend? Just open it.
      </p>

      {creating && <NewTripSheet onClose={() => setCreating(false)} />}
      {deleting && (
        <DeleteTripSheet
          trip={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            setTrips(recentTrips());
          }}
        />
      )}
    </>
  );
}
