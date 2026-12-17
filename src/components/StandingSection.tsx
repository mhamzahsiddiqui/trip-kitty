import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { fmt } from '../../shared/money';
import type { RecentTrip } from '../lib/local';
import type { Amounts, PersonStanding, PersonTrip } from '../lib/standing';
import { useStanding } from '../hooks/useStanding';

const direction = (amount: number) => (amount > 0 ? 'owes you' : 'you owe');
const tone = (amount: number) => (amount > 0 ? 'owed' : 'owe');

function Total({ label, amounts, className }: { label: string; amounts: Amounts; className: string }) {
  return (
    <div>
      <span className="eyebrow">{label}</span>
      {amounts.length ? (
        amounts.map(({ currency, amount }) => (
          <span key={currency} className={`amt ${className}`}>
            {fmt(amount, currency)}
          </span>
        ))
      ) : (
        <span className="muted">Nothing</span>
      )}
    </div>
  );
}

/** A trip's amount, linking to the trip so you can settle it there. */
function TripRow({ line, name }: { line: PersonTrip; name?: string }) {
  return (
    <Link to={`/t/${line.key}`} className="row">
      <span className="r-main">
        {name && <span className="r-title">{name}</span>}
        <span className={name ? 'r-sub' : undefined}>
          {line.trip} <span className="muted">· {direction(line.amount)}</span>
        </span>
      </span>{' '}
      <span className={`amt ${tone(line.amount)}`}>{fmt(line.amount, line.currency)}</span>
    </Link>
  );
}

function Person({ person }: { person: PersonStanding }) {
  const [first, ...more] = person.trips;
  // With a single trip, the overall line would only repeat the trip's own amount.
  if (first && !more.length) return <TripRow line={first} name={person.name} />;
  const overall = person.overall.filter((o) => o.amount !== 0);
  return (
    <>
      <div className="stand-person">
        <span className="r-title">{person.name}</span>
        <span className="stand-overall">
          {overall.length
            ? overall.map(({ currency, amount }, i) => (
                <Fragment key={currency}>
                  {i > 0 && <span className="muted"> · </span>}
                  <span className={tone(amount)}>
                    {direction(amount)} <span className="amt">{fmt(amount, currency)}</span>
                  </span>
                </Fragment>
              ))
            : 'even'}{' '}
          <span className="muted">overall</span>
        </span>
      </div>
      {person.trips.map((line) => (
        <TripRow key={line.key} line={line} />
      ))}
    </>
  );
}

/** "You get back / You owe" across every trip on this device, grouped by person. */
export default function StandingSection({ trips }: { trips: RecentTrip[] }) {
  const { standing, hasCounted, needsMe, failed, refresh } = useStanding(trips);
  return (
    <section className="standing" aria-label="Your balances">
      {hasCounted && !standing && !failed && <p className="list stand-note muted">Working out your balances…</p>}
      {hasCounted && standing?.people.length === 0 && (
        <p className="list stand-note">
          <span className="pill ok">You’re all settled up</span>
        </p>
      )}
      {hasCounted && standing && standing.people.length > 0 && (
        <div className="list">
          <div className="stand-totals">
            <Total label="You get back" amounts={standing.getBack} className="owed" />
            <Total label="You owe" amounts={standing.owe} className="owe" />
          </div>
          {standing.people.map((p, i) => (
            // Namesakes on one trip share a name and a trip, so only the position tells them apart.
            <Person key={i} person={p} />
          ))}
        </div>
      )}
      {hasCounted && failed && (
        <p className="hint" role="status">
          {standing ? 'Couldn’t refresh your balances, so these may be out of date.' : 'Couldn’t load your balances.'}{' '}
          <button type="button" className="link-btn" onClick={refresh}>
            Try again
          </button>
        </p>
      )}
      {needsMe.length > 0 && (
        <p className="hint">
          Not counted yet:{' '}
          {needsMe.map((t, i) => (
            <Fragment key={t.key}>
              {i > 0 && ', '}
              <Link to={`/t/${t.key}`}>{t.name}</Link>
            </Fragment>
          ))}
          . Open {needsMe.length > 1 ? 'each one' : 'it'} and pick which person is you.
        </p>
      )}
    </section>
  );
}
