import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api';
import { balances, settlePlan, fmt } from '../../shared/money';
import { rememberTrip, forgetTrip, getMe, setMe as saveMe } from '../lib/local';
import { dayLabel, firstName } from '../lib/util';
import { useToast } from '../components/toast-context';
import ExpenseSheet from '../components/ExpenseSheet';
import PaymentSheet from '../components/PaymentSheet';
import MemberSheet from '../components/MemberSheet';
import TripSettingsSheet from '../components/TripSettingsSheet';
import MessageSheet from '../components/MessageSheet';
import DeleteTripSheet from '../components/DeleteTripSheet';
import type { MessageSheetProps } from '../components/MessageSheet';
import type { EmailType, Entry, EntryInput, Expense, Member, MemberId, Payment, SplitType, Transfer, TripWithEntries } from '../../shared/types';

const SPLIT_LABEL: Record<SplitType, string> = { equal: 'equally', exact: 'by amounts', percent: 'by %', shares: 'by shares' };

type Tab = 'expenses' | 'balances' | 'people';
type MessageSheetState = Omit<MessageSheetProps, 'trip' | 'sentAt' | 'onEditPerson' | 'onClose'> & {
  /** When set, the sheet tracks this member live (e.g. after their contact details are edited). */
  memberId?: MemberId;
  sentAtField?: 'invitedAt' | 'remindedAt';
};
type SheetState =
  | { kind: 'expense'; entry?: Expense }
  | { kind: 'payment'; entry?: Payment; preset?: Transfer }
  | { kind: 'member'; member?: Member | undefined }
  | { kind: 'settings' }
  | { kind: 'delete' }
  | ({ kind: 'message' } & MessageSheetState);
const POLL_MS = 20000;

export default function Trip() {
  const tripKey = useParams().tripKey ?? '';
  const nav = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<TripWithEntries | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<Tab>('expenses');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [me, setMeState] = useState(() => getMe(tripKey));

  // State is only set once the request settles, never synchronously inside the effect below.
  const load = useCallback(
    () =>
      api.getTrip(tripKey).then(
        (d) => {
          setData(d);
          setLoadError('');
          rememberTrip(d.trip);
        },
        (e: unknown) => {
          if (e instanceof ApiError && e.status === 404) forgetTrip(tripKey);
          setLoadError(errorMessage(e));
        },
      ),
    [tripKey],
  );

  // Load, then keep in sync with friends' changes while the tab is visible.
  useEffect(() => {
    void load();
    const tick = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const t = setInterval(tick, POLL_MS);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', tick);
    };
  }, [load]);

  const trip = data?.trip;
  const entries = useMemo(() => data?.entries ?? [], [data]);
  const calc = useMemo(() => (trip ? balances(trip.members, entries) : null), [trip, entries]);
  const plan = useMemo(() => (calc ? settlePlan(calc.net) : []), [calc]);

  if (loadError && !data) {
    return (
      <div className="empty">
        <h2>Can't open this trip</h2>
        <p className="muted">{loadError}</p>
        <button className="btn ghost" onClick={load}>
          Try again
        </button>
      </div>
    );
  }
  if (!trip || !calc) {
    return (
      <div className="empty">
        <p className="muted">Opening trip…</p>
      </div>
    );
  }

  const cur = trip.currency;
  const nameOf = (id: MemberId) => trip.members.find((m) => m.id === id)?.name || 'Someone';
  const memberOf = (id: MemberId | undefined) => trip.members.find((m) => m.id === id);
  const link = `${window.location.origin}/t/${trip.key}`;
  const close = () => setSheet(null);
  const chooseMe = (id: MemberId) => {
    setMeState(id || null);
    saveMe(trip.key, id || null);
  };

  // Every write returns an error message (string) or nothing on success.
  const run = async (fn: () => Promise<unknown>, okMsg: string): Promise<string | null> => {
    try {
      await fn();
      toast(okMsg);
      close();
      await load();
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  };
  const saveEntry = (id: string | undefined) => (body: EntryInput) =>
    run(
      () => (id ? api.updateEntry(trip.key, id, body) : api.addEntry(trip.key, body)),
      body.kind === 'payment' ? 'Payment recorded' : id ? 'Expense updated' : 'Expense added',
    );
  const runOrToast = async (fn: () => Promise<unknown>, okMsg: string) => {
    const err = await run(fn, okMsg);
    if (err) toast(err);
    return !err;
  };
  const deleteEntry = (id: string) => runOrToast(() => api.deleteEntry(trip.key, id), 'Deleted');

  const autoEmail = (type: EmailType, memberId: MemberId) => async () => {
    try {
      const res = await api.sendEmail(trip.key, { type, memberId, fromMemberId: me });
      setData((d) => d && { ...d, trip: res.trip });
      toast(`Email sent to ${nameOf(memberId)}`);
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  const used = new Set<MemberId>();
  entries.forEach((e) => {
    if (e.kind === 'payment') {
      used.add(e.from);
      used.add(e.to);
    } else {
      used.add(e.paidBy);
      Object.keys(e.shares).forEach((id) => used.add(id));
    }
  });

  const inviteSheet = (m: Member) => {
    const from = me ? firstName(nameOf(me)) : 'I';
    setSheet({
      kind: 'message',
      title: `Invite ${m.name}`,
      person: m,
      link,
      subject: `Join our ${trip.name} trip on Trip Kitty`,
      initialMessage: `Hi ${firstName(m.name)}! ${from === 'I' ? "I've" : `${from} has`} added you to our "${trip.name}" trip on Trip Kitty. Add your expenses and see who owes what here: ${link}`,
      onAutoEmail: autoEmail('invite', m.id),
      sentAtField: 'invitedAt',
      memberId: m.id,
    });
  };
  const remindSheet = (debtorId: MemberId | null) => {
    if (!debtorId) {
      setSheet({
        kind: 'message',
        title: 'Share settle-up summary',
        person: null,
        link,
        subject: `${trip.name}: settle-up`,
        groupHint: "Send this to your trip's WhatsApp group. WhatsApp will ask which chat to send it to.",
        initialMessage: `${trip.name}: settle-up\n${plan.map((p) => `• ${nameOf(p.from)} pays ${nameOf(p.to)} ${fmt(p.amount, cur)}`).join('\n')}\n\nTotal trip spend: ${fmt(calc.total, cur)}\nDetails: ${link}`,
      });
      return;
    }
    const mine = plan.filter((p) => p.from === debtorId);
    const sum = mine.reduce((a, b) => a + b.amount, 0);
    setSheet({
      kind: 'message',
      title: `Remind ${nameOf(debtorId)}`,
      person: memberOf(debtorId),
      subject: `Reminder: ${trip.name} trip`,
      initialMessage: `Hi ${firstName(nameOf(debtorId))}! Quick reminder from our ${trip.name} trip: you owe ${mine.map((p) => `${fmt(p.amount, cur)} to ${firstName(nameOf(p.to))}`).join(' and ')}${mine.length > 1 ? ` (${fmt(sum, cur)} total)` : ''}. Please send it on UPI when you get a chance. Details: ${link}`,
      onAutoEmail: autoEmail('remind', debtorId),
      sentAtField: 'remindedAt',
      memberId: debtorId,
    });
  };

  const nExp = entries.filter((e) => e.kind !== 'payment').length;
  const groups: { date: string; items: Entry[] }[] = [];
  for (const e of entries) {
    const g = groups[groups.length - 1];
    if (g?.date === e.date) g.items.push(e);
    else groups.push({ date: e.date, items: [e] });
  }
  const maxNet = Math.max(1, ...Object.values(calc.net).map(Math.abs));

  return (
    <>
      <div className={`me-bar${me ? '' : ' ask'}`}>
        <label htmlFor="me-select">{me ? 'You are' : 'Which one is you?'}</label>
        <select id="me-select" value={me || ''} onChange={(e) => chooseMe(e.target.value)}>
          <option value="">Choose…</option>
          {trip.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        {me && calc.net[me] !== undefined && (
          <span className={`num ${calc.net[me] > 0 ? 'bal-val owed' : calc.net[me] < 0 ? 'bal-val owe' : 'muted'}`}>
            {calc.net[me] > 0 ? `You get back ${fmt(calc.net[me], cur)}` : calc.net[me] < 0 ? `You owe ${fmt(calc.net[me], cur)}` : "You're settled up"}
          </span>
        )}
      </div>

      <section className="trip-head">
        <div>
          <span className="eyebrow">
            {cur} · {trip.members.length} people
          </span>
          <h1>{trip.name}</h1>
        </div>
        <div className="head-actions">
          <button className="btn ghost danger-text" onClick={() => setSheet({ kind: 'delete' })}>
            Delete trip
          </button>
          <button className="btn ghost" onClick={() => setSheet({ kind: 'payment' })}>
            Record payment
          </button>
          <button className="btn primary" onClick={() => setSheet({ kind: 'expense' })}>
            Add expense
          </button>
        </div>
      </section>

      <div className="strip">
        <div>
          <span className="eyebrow">Total spent</span>
          <span className="amt">{fmt(calc.total, cur)}</span>
        </div>
        <div>
          <span className="eyebrow">Expenses</span>
          <span className="amt">{nExp}</span>
        </div>
        <div>
          <span className="eyebrow">Status</span>
          {plan.length ? (
            <span className="pill due">
              {plan.length} payment{plan.length > 1 ? 's' : ''} to settle
            </span>
          ) : (
            <span className="pill ok">All settled</span>
          )}
        </div>
      </div>

      <nav className="tabs" role="tablist">
        {(
          [
            ['expenses', 'Expenses'],
            ['balances', 'Balances'],
            ['people', 'People'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className="tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </nav>

      {tab === 'expenses' &&
        (entries.length ? (
          groups.map((g) => (
            <div className="day" key={g.date}>
              <h3>{dayLabel(g.date)}</h3>
              <div className="list">
                {g.items.map((e) =>
                  e.kind === 'payment' ? (
                    <button key={e.id} className="row payment" onClick={() => setSheet({ kind: 'payment', entry: e })}>
                      <div className="r-main">
                        <span className="r-title">
                          <span className="tag">Paid</span>
                          {nameOf(e.from)} → {nameOf(e.to)}
                        </span>
                        {e.note && <span className="r-sub">{e.note}</span>}
                      </div>
                      <div className="r-amt">
                        <span className="amt">{fmt(e.amount, cur)}</span>
                      </div>
                    </button>
                  ) : (
                    <button key={e.id} className="row" onClick={() => setSheet({ kind: 'expense', entry: e })}>
                      <div className="r-main">
                        <span className="r-title">{e.desc}</span>
                        <span className="r-sub">
                          {nameOf(e.paidBy)} paid · split {SPLIT_LABEL[e.split.type]} between {Object.keys(e.shares).length}
                        </span>
                      </div>
                      <div className="r-amt">
                        <span className="amt">{fmt(e.amount, cur)}</span>
                        {me && e.shares[me] ? <span className="r-sub">your share {fmt(e.shares[me], cur)}</span> : null}
                      </div>
                    </button>
                  ),
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="empty">
            <h2>Nothing added yet</h2>
            <p className="muted">Add the first cost of the trip: tickets, the hotel, the cab from the station.</p>
            <button className="btn primary" onClick={() => setSheet({ kind: 'expense' })}>
              Add expense
            </button>
          </div>
        ))}

      {tab === 'balances' && (
        <>
          <h3>Who's up, who's down</h3>
          <div className="list">
            {trip.members.map((m) => {
              const v = calc.net[m.id] ?? 0;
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
                    Paid {fmt(calc.paid[m.id] ?? 0, cur)} · their share {fmt(calc.share[m.id] ?? 0, cur)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="section">
            <div className="section-head">
              <h3>Suggested payments</h3>
              {plan.length > 0 && (
                <button className="btn ghost small" onClick={() => remindSheet(null)}>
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
                      <button className="btn ghost small" onClick={() => remindSheet(p.from)}>
                        Remind {firstName(nameOf(p.from))}
                      </button>
                      <button className="btn primary small" onClick={() => setSheet({ kind: 'payment', preset: p })}>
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
      )}

      {tab === 'people' && (
        <>
          <div className="section-head">
            <h3>On this trip</h3>
            <div className="settle-actions">
              <button
                className="btn ghost small"
                onClick={() =>
                  setSheet({
                    kind: 'message',
                    title: 'Share trip link',
                    person: null,
                    link,
                    subject: `Join our ${trip.name} trip on Trip Kitty`,
                    groupHint: 'Anyone with this link can view and add expenses, so share it only with the group.',
                    initialMessage: `Let's split our "${trip.name}" trip costs on Trip Kitty. Add your expenses here: ${link}`,
                  })
                }
              >
                Share link
              </button>
              <button className="btn ghost small" onClick={() => setSheet({ kind: 'member' })}>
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
                    <button className="btn ghost small" onClick={() => inviteSheet(m)}>
                      Invite
                    </button>
                  )}
                  <button className="btn ghost small" onClick={() => setSheet({ kind: 'member', member: m })}>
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
            <button className="btn ghost small" onClick={() => setSheet({ kind: 'settings' })}>
              Rename trip or change currency
            </button>
            <button className="btn danger-ghost small" onClick={() => setSheet({ kind: 'delete' })}>
              Delete trip for everyone
            </button>
          </div>
        </>
      )}

      <button className="btn primary fab" onClick={() => setSheet({ kind: 'expense' })}>
        + Add expense
      </button>

      {sheet?.kind === 'expense' && (
        <ExpenseSheet
          trip={trip}
          entry={sheet.entry}
          defaultPayer={me}
          onSave={saveEntry(sheet.entry?.id)}
          onDelete={() => sheet.entry && deleteEntry(sheet.entry.id)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'payment' && (
        <PaymentSheet
          trip={trip}
          entry={sheet.entry}
          preset={sheet.preset}
          onSave={saveEntry(sheet.entry?.id)}
          onDelete={() => sheet.entry && deleteEntry(sheet.entry.id)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'member' && (
        <MemberSheet
          member={sheet.member}
          used={!!sheet.member && used.has(sheet.member.id)}
          onSave={(m) =>
            run(() => (sheet.member ? api.updateMember(trip.key, sheet.member.id, m) : api.addMember(trip.key, m)), sheet.member ? 'Saved' : `${m.name} added`)
          }
          onRemove={() => {
            const id = sheet.member?.id;
            if (id) void runOrToast(() => api.removeMember(trip.key, id), 'Removed');
          }}
          onClose={close}
        />
      )}
      {sheet?.kind === 'settings' && <TripSettingsSheet trip={trip} onSave={(p) => runOrToast(() => api.updateTrip(trip.key, p), 'Saved')} onClose={close} />}
      {sheet?.kind === 'delete' && <DeleteTripSheet trip={trip} expenseCount={nExp} onDeleted={() => nav('/')} onClose={close} />}
      {sheet?.kind === 'message' && (
        <MessageSheet
          {...sheet}
          trip={trip}
          person={sheet.memberId ? memberOf(sheet.memberId) : sheet.person}
          sentAt={sheet.memberId && sheet.sentAtField ? memberOf(sheet.memberId)?.[sheet.sentAtField] : null}
          onEditPerson={() => setSheet({ kind: 'member', member: memberOf(sheet.memberId) })}
          onClose={close}
        />
      )}
    </>
  );
}
