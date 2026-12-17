import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useTrip } from '../hooks/useTrip';
import { useMe } from '../hooks/useMe';
import { expenseCount, involvedMemberIds, memberName } from '../lib/trip';
import { inviteMessage, reminderMessage, settleSummaryMessage, shareLinkMessage } from '../lib/messages';
import { useToast } from '../components/toast-context';
import MeBar from '../components/trip/MeBar';
import TripSummary from '../components/trip/TripSummary';
import ExpensesTab from '../components/trip/ExpensesTab';
import BalancesTab from '../components/trip/BalancesTab';
import PeopleTab from '../components/trip/PeopleTab';
import ExpenseSheet from '../components/ExpenseSheet';
import PaymentSheet from '../components/PaymentSheet';
import MemberSheet from '../components/MemberSheet';
import TripSettingsSheet from '../components/TripSettingsSheet';
import MessageSheet, { type MessageSheetProps } from '../components/MessageSheet';
import DeleteTripSheet from '../components/DeleteTripSheet';
import type { EmailType, EntryInput, Expense, Member, MemberId, Payment, Transfer } from '../../shared/types';

const TABS = [
  ['expenses', 'Expenses'],
  ['balances', 'Balances'],
  ['people', 'People'],
] as const;
type Tab = (typeof TABS)[number][0];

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

export default function Trip() {
  const tripKey = useParams().tripKey ?? '';
  const nav = useNavigate();
  const toast = useToast();
  const { view, error, reload, replaceTrip } = useTrip(tripKey);
  const [me, chooseMe] = useMe(tripKey);
  const [tab, setTab] = useState<Tab>('expenses');
  const [sheet, setSheet] = useState<SheetState | null>(null);

  if (!view) {
    return error ? (
      <div className="empty">
        <h2>Can't open this trip</h2>
        <p className="muted">{error}</p>
        <button className="btn ghost" onClick={reload}>
          Try again
        </button>
      </div>
    ) : (
      <div className="empty">
        <p className="muted">Opening trip…</p>
      </div>
    );
  }

  const { trip, entries, totals, plan } = view;
  const nameOf = (id: MemberId) => memberName(trip.members, id);
  const memberOf = (id: MemberId | undefined) => trip.members.find((m) => m.id === id);
  const link = `${window.location.origin}/t/${trip.key}`;
  const close = () => setSheet(null);

  // Every write resolves to an error message, or null on success.
  const run = async (fn: () => Promise<unknown>, okMsg: string): Promise<string | null> => {
    try {
      await fn();
      toast(okMsg);
      close();
      await reload();
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  };
  const runOrToast = async (fn: () => Promise<unknown>, okMsg: string) => {
    const err = await run(fn, okMsg);
    if (err) toast(err);
    return !err;
  };
  const saveEntry = (id: string | undefined) => (body: EntryInput) =>
    run(
      () => (id ? api.updateEntry(trip.key, id, body) : api.addEntry(trip.key, body)),
      body.kind === 'payment' ? 'Payment recorded' : id ? 'Expense updated' : 'Expense added',
    );
  const deleteEntry = (id: string) => runOrToast(() => api.deleteEntry(trip.key, id), 'Deleted');

  const autoEmail = (type: EmailType, memberId: MemberId) => async () => {
    try {
      const res = await api.sendEmail(trip.key, { type, memberId, fromMemberId: me });
      await replaceTrip(res.trip);
      toast(`Email sent to ${nameOf(memberId)}`);
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  const showShareLink = () => {
    const { subject, text } = shareLinkMessage(trip, link);
    setSheet({
      kind: 'message',
      title: 'Share trip link',
      person: null,
      link,
      subject,
      initialMessage: text,
      groupHint: 'Anyone with this link can view and add expenses, so share it only with the group.',
    });
  };
  const showInvite = (m: Member) => {
    const { subject, text } = inviteMessage(trip, m, me ? nameOf(me) : null, link);
    setSheet({
      kind: 'message',
      title: `Invite ${m.name}`,
      person: m,
      link,
      subject,
      initialMessage: text,
      onAutoEmail: autoEmail('invite', m.id),
      sentAtField: 'invitedAt',
      memberId: m.id,
    });
  };
  const showSettleSummary = () => {
    const { subject, text } = settleSummaryMessage(trip, plan, totals.total, link);
    setSheet({
      kind: 'message',
      title: 'Share settle-up summary',
      person: null,
      link,
      subject,
      initialMessage: text,
      groupHint: "Send this to your trip's WhatsApp group. WhatsApp will ask which chat to send it to.",
    });
  };
  const showReminder = (debtorId: MemberId) => {
    const { subject, text } = reminderMessage(trip, debtorId, plan, link);
    setSheet({
      kind: 'message',
      title: `Remind ${nameOf(debtorId)}`,
      person: memberOf(debtorId),
      subject,
      initialMessage: text,
      onAutoEmail: autoEmail('remind', debtorId),
      sentAtField: 'remindedAt',
      memberId: debtorId,
    });
  };

  return (
    <>
      <MeBar members={trip.members} me={me} net={totals.net} currency={trip.currency} onChoose={chooseMe} />

      <TripSummary
        trip={trip}
        total={totals.total}
        expenseCount={expenseCount(entries)}
        paymentsToSettle={plan.length}
        onDelete={() => setSheet({ kind: 'delete' })}
        onRecordPayment={() => setSheet({ kind: 'payment' })}
        onAddExpense={() => setSheet({ kind: 'expense' })}
      />

      <nav className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} className="tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>

      {tab === 'expenses' && (
        <ExpensesTab
          trip={trip}
          entries={entries}
          me={me}
          onOpen={(entry) => setSheet(entry.kind === 'payment' ? { kind: 'payment', entry } : { kind: 'expense', entry })}
          onAddExpense={() => setSheet({ kind: 'expense' })}
        />
      )}
      {tab === 'balances' && (
        <BalancesTab
          trip={trip}
          me={me}
          totals={totals}
          plan={plan}
          onShareSummary={showSettleSummary}
          onRemind={showReminder}
          onMarkPaid={(preset) => setSheet({ kind: 'payment', preset })}
        />
      )}
      {tab === 'people' && (
        <PeopleTab
          trip={trip}
          me={me}
          onShareLink={showShareLink}
          onAddPerson={() => setSheet({ kind: 'member' })}
          onInvite={showInvite}
          onEdit={(member) => setSheet({ kind: 'member', member })}
          onEditTrip={() => setSheet({ kind: 'settings' })}
          onDeleteTrip={() => setSheet({ kind: 'delete' })}
        />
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
          used={!!sheet.member && involvedMemberIds(entries).has(sheet.member.id)}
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
      {sheet?.kind === 'delete' && <DeleteTripSheet trip={trip} expenseCount={expenseCount(entries)} onDeleted={() => nav('/')} onClose={close} />}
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
