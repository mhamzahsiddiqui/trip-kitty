import { useState } from 'react';
import { waNumber } from '../../shared/money';
import { copyText, timeAgo } from '../lib/util';
import { useToast } from './toast-context';
import type { Member } from '../../shared/types';

interface Props {
  person: Member | null | undefined;
  message: string;
  subject: string;
  emailEnabled: boolean;
  onAutoEmail?: (() => Promise<void>) | undefined;
  sentAt?: number | null | undefined;
}

/**
 * Ways to get a message to someone:
 * - Automatic email through the server (Resend), when it's set up and they have an email
 * - WhatsApp / SMS / email app with the message pre-filled (free, you tap send)
 * - Copy
 */
export default function SendOptions({ person, message, subject, emailEnabled, onAutoEmail, sentAt }: Props) {
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const enc = encodeURIComponent(message);
  const num = person ? waNumber(person.phone) : '';

  async function auto() {
    setSending(true);
    try {
      await onAutoEmail?.();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="form" style={{ marginTop: 0 }}>
      {person && emailEnabled && person.email && onAutoEmail && (
        <div className="field">
          <button type="button" className="btn primary" disabled={sending} onClick={auto}>
            {sending ? 'Sending…' : `Email ${person.email} now`}
          </button>
          {sentAt ? <span className="sent">Last emailed {timeAgo(sentAt)}</span> : null}
        </div>
      )}
      <div className="send-grid">
        <a className="btn wa" href={`https://wa.me/${num}?text=${enc}`} target="_blank" rel="noopener noreferrer">
          WhatsApp
        </a>
        {person?.phone && (
          <a className="btn ghost" href={`sms:${person.phone.replace(/[^\d+]/g, '')}?&body=${enc}`}>
            Text message
          </a>
        )}
        {person?.email && (
          <a className="btn ghost" href={`mailto:${person.email}?subject=${encodeURIComponent(subject)}&body=${enc}`}>
            Email app
          </a>
        )}
        <button
          type="button"
          className="btn ghost"
          onClick={async () => toast((await copyText(message)) ? 'Message copied' : 'Could not copy. Select the text and copy it.')}
        >
          Copy message
        </button>
      </div>
      <p className="hint">
        {emailEnabled && person?.email
          ? 'The first button sends an email straight away. The others open WhatsApp, Messages or your mail app with the message filled in, and you tap send.'
          : 'These open WhatsApp, Messages or your mail app with the message filled in. You tap send there.'}
      </p>
    </div>
  );
}
