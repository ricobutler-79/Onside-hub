import 'server-only';

/** Escape text before putting it into an email's HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Sends an email through Resend if RESEND_API_KEY is set. Returns false when
 * email isn't configured, so callers can fall back to showing a link to copy.
 */
export async function sendEmail(message: { to: string; subject: string; html: string }): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return false;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, html: message.html }),
  });
  if (!response.ok) {
    console.error('Email failed', response.status);
    return false;
  }
  return true;
}

/**
 * Sends several emails in one request (Resend's batch endpoint, up to 100 at a time), so a
 * send-to-everyone doesn't run into the per-second sending limit. Returns how many of the
 * messages were accepted, in order from the start; 0 when email isn't configured.
 */
export async function sendEmails(messages: { to: string; subject: string; html: string }[]): Promise<number> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from || messages.length === 0) return 0;

  let accepted = 0;
  for (let start = 0; start < messages.length; start += 100) {
    const chunk = messages.slice(start, start + 100);
    const response = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(chunk.map((m) => ({ from, to: [m.to], subject: m.subject, html: m.html }))),
    });
    if (!response.ok) {
      console.error('Batch email failed', response.status);
      return accepted;
    }
    accepted += chunk.length;
  }
  return accepted;
}
