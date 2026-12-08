import { useState } from 'react';
import Sheet from './Sheet';
import SendOptions from './SendOptions';
import { copyText } from '../lib/util';
import { useToast } from './toast-context';

import type { Member, Trip } from '../../shared/types';

export interface MessageSheetProps {
  title: string;
  /** Who the message is for; null for group messages. */
  person: Member | null | undefined;
  initialMessage: string;
  subject: string;
  link?: string | undefined;
  trip: Trip;
  onAutoEmail?: (() => Promise<void>) | undefined;
  sentAt?: number | null | undefined;
  onEditPerson: () => void;
  onClose: () => void;
  groupHint?: string | undefined;
}

/** Shared sheet for invites, reminders and the group settle-up summary. */
export default function MessageSheet({
  title,
  person,
  initialMessage,
  subject,
  link,
  trip,
  onAutoEmail,
  sentAt,
  onEditPerson,
  onClose,
  groupHint,
}: MessageSheetProps) {
  const toast = useToast();
  const [message, setMessage] = useState(initialMessage);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="form">
        {link && (
          <div className="field">
            <span>Trip link (anyone with it can view and edit)</span>
            <div className="share-link">
              <code>{link}</code>
              <button type="button" className="btn ghost small" onClick={async () => toast((await copyText(link)) ? 'Link copied' : 'Could not copy the link')}>
                Copy
              </button>
            </div>
          </div>
        )}
        <label className="field">
          <span>Message for WhatsApp / SMS (you can edit it)</span>
          <textarea rows={person ? 5 : 7} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        {person ? (
          <div className="contact-box">
            <span>Mobile: {person.phone ? <b>{person.phone}</b> : <span className="missing">not saved</span>}</span>
            <span>Email: {person.email ? <b>{person.email}</b> : <span className="missing">not saved</span>}</span>
            {(!person.phone || !person.email) && (
              <button type="button" className="link-btn" onClick={onEditPerson}>
                Add contact details
              </button>
            )}
          </div>
        ) : (
          groupHint && <p className="hint">{groupHint}</p>
        )}
        <SendOptions person={person} message={message} subject={subject} emailEnabled={trip.emailEnabled} onAutoEmail={onAutoEmail} sentAt={sentAt} />
        <div className="sheet-actions">
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Sheet>
  );
}
