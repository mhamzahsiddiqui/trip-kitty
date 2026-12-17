import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useTrip } from '../hooks/useTrip';
import { useTripChanges } from '../hooks/useTripChanges';
import { useMe } from '../hooks/useMe';
import { isUnsaved, newEntryId, unresolved, type TrackedChange } from '../lib/changes';
import { expenseCount, involvedMemberIds, memberName } from '../lib/trip';
import { inviteMessage, reminderMessage, settleSummaryMessage, shareLinkMessage } from '../lib/messages';
import { useToast } from '../components/toast-context';
import MeBar from '../components/trip/MeBar';
import TripSummary from '../components/trip/TripSummary';
import ExpensesTab from '../components/trip/ExpensesTab';
import FailedChanges from '../components/trip/FailedChanges';
import BalancesTab from '../components/trip/BalancesTab';
import PeopleTab from '../components/trip/PeopleTab';
import ExpenseSheet from '../components/ExpenseSheet';
import PaymentSheet from '../components/PaymentSheet';
import MemberSheet from '../components/MemberSheet';
import TripSettingsSheet from '../components/TripSettingsSheet';
import MessageSheet, { type MessageSheetProps } from '../components/MessageSheet';
import DeleteTripSheet from '../components/DeleteTripSheet';
import type {
  EmailType,
  Entry,
  EntryInput,
  Expense,
  ExpenseInput,
  Member,
  MemberId,
  MemberInput,
  Payment,
  PaymentInput,
  Transfer,
  Trip as TripType,
} from '../../shared/types';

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
  // `id` and `draft` are set when trying a failed save again.
  | { kind: 'expense'; entry?: Expense | undefined; id?: string; draft?: ExpenseInput }
  | { kind: 'payment'; entry?: Payment | undefined; id?: string; draft?: PaymentInput; preset?: Transfer }
  | { kind: 'member'; member?: Member | undefined; draft?: MemberInput }
  | { kind: 'settings'; draft?: Pick<TripType, 'name' | 'currency'> }
  | { kind: 'delete' }
  | ({ kind: 'message' } & MessageSheetState);

export default function Trip() {
  const tripKey = useParams().tripKey ?? '';
  const nav = useNavigate();
  const toast = useToast();
  const { changes, submit, discard } = useTripChanges(tripKey);
  const { view, error, reload, replaceTrip } = useTrip(tripKey, changes);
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

  // These show at once and are saved in the background (see lib/changes.ts).
  const saveEntry = (entry: Entry | undefined, retriedId?: string) => (input: EntryInput) => {
    const id = entry?.id ?? retriedId ?? newEntryId();
    submit({ type: 'saveEntry', id, isNew: !entry || isUnsaved(changes, id), input, at: Date.now() });
    close();
  };
  const deleteEntry = (entry: Entry | undefined) => () => {
    if (entry) submit({ type: 'deleteEntry', entry });
    close();
  };
  const failed = unresolved(changes);
  const savingIds = new Set(changes.flatMap(({ status, change }) => (status === 'pending' && change.type === 'saveEntry' ? [change.id] : [])));
  const retry = ({ mutationId, change }: TrackedChange) => {
    switch (change.type) {
      case 'saveEntry': {
        const { id, input } = change;
        const entry = entries.find((e) => e.id === id);
        if (input.kind === 'payment') setSheet({ kind: 'payment', id, draft: input, entry: entry?.kind === 'payment' ? entry : undefined });
        else setSheet({ kind: 'expense', id, draft: input, entry: entry?.kind === 'expense' ? entry : undefined });
        break;
      }
      case 'updateMember':
        setSheet({ kind: 'member', member: memberOf(change.id), draft: change.input });
        break;
      case 'updateTrip':
        setSheet({ kind: 'settings', draft: change.input });
        break;
      case 'deleteEntry':
        discard(mutationId);
        submit(change);
    }
  };

  // Adding or removing a person waits for the server, which gives them an id and checks they have no expenses.
  const runForTrip = async (fn: () => Promise<{ trip: TripType }>, okMsg: string): Promise<string | null> => {
    try {
      await replaceTrip((await fn()).trip);
      toast(okMsg);
      close();
      void reload();
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  };
  const saveMember = (member: Member | undefined) => async (input: MemberInput) => {
    if (!member) return runForTrip(() => api.addMember(trip.key, input), `${input.name} added`);
    submit({ type: 'updateMember', id: member.id, input });
    close();
    return null;
  };
  const removeMember = async (id: MemberId) => {
    const err = await runForTrip(() => api.removeMember(trip.key, id), 'Removed');
    if (err) toast(err);
  };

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
      <FailedChanges failed={failed} onRetry={retry} onDiscard={(f) => discard(f.mutationId)} />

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
          savingIds={savingIds}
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
          draft={sheet.draft}
          defaultPayer={me}
          onSave={saveEntry(sheet.entry, sheet.id)}
          onDelete={deleteEntry(sheet.entry)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'payment' && (
        <PaymentSheet
          trip={trip}
          entry={sheet.entry}
          draft={sheet.draft}
          preset={sheet.preset}
          onSave={saveEntry(sheet.entry, sheet.id)}
          onDelete={deleteEntry(sheet.entry)}
          onClose={close}
        />
      )}
      {sheet?.kind === 'member' && (
        <MemberSheet
          member={sheet.member}
          used={!!sheet.member && involvedMemberIds(entries).has(sheet.member.id)}
          draft={sheet.draft}
          onSave={saveMember(sheet.member)}
          onRemove={() => {
            if (sheet.member) void removeMember(sheet.member.id);
          }}
          onClose={close}
        />
      )}
      {sheet?.kind === 'settings' && (
        <TripSettingsSheet
          trip={trip}
          draft={sheet.draft}
          onSave={(input) => {
            submit({ type: 'updateTrip', input });
            close();
          }}
          onClose={close}
        />
      )}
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
