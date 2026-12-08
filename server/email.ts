import { Resend } from 'resend';

export function emailEnabled(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export function appUrl(): string {
  return (process.env.APP_URL || process.env.URL || 'http://localhost:8673').replace(/\/$/, '');
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

export interface MailContent {
  subject: string;
  heading: string;
  bodyText: string;
  buttonText: string;
}

export interface Mail extends MailContent {
  to: string;
  link: string;
  replyTo?: string | undefined;
}

function layout({ heading, bodyText, buttonText, link }: Omit<Mail, 'to' | 'subject' | 'replyTo'>) {
  const paragraphs = esc(bodyText)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.5">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#F1F4F3;font-family:Helvetica,Arial,sans-serif;color:#14201E">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:14px;padding:28px">
  <tr><td>
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5A6A66;font-weight:bold">Trip Kitty</p>
    <h1 style="margin:0 0 18px;font-size:22px;line-height:1.2">${esc(heading)}</h1>
    ${paragraphs}
    <p style="margin:22px 0 8px"><a href="${esc(link)}" style="display:inline-block;background:#0D6B5F;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">${esc(buttonText)}</a></p>
    <p style="margin:16px 0 0;font-size:12px;color:#5A6A66">Or open this link: ${esc(link)}</p>
  </td></tr></table>
  <p style="font-size:11px;color:#5A6A66;margin-top:14px">You got this because a friend added your email to a trip on Trip Kitty.</p>
  </td></tr></table></body></html>`;
}

export async function sendEmail({ to, subject, heading, bodyText, buttonText, link, replyTo }: Mail) {
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { data, error } = await resend.emails.send({
    from: process.env.EMAIL_FROM || 'Trip Kitty <onboarding@resend.dev>',
    to: [to],
    subject,
    html: layout({ heading, bodyText, buttonText, link }),
    text: `${bodyText}\n\n${buttonText}: ${link}`,
    ...(replyTo ? { replyTo } : {}),
  });
  if (error) {
    throw Object.assign(new Error(error.message || 'Email could not be sent'), { status: 502, expose: true });
  }
  return data;
}
