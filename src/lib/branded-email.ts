import 'server-only';
import { env } from '@/lib/env';
import { escapeHtml } from '@/lib/email';

/**
 * Onside-branded email: charcoal header with the logo and red rule, a heading, short
 * paragraphs, an optional box of facts, an optional button and a small footer. Table layout and inline styles, because
 * email apps ignore stylesheets. All text passed in is escaped here.
 */
export function brandedEmail(message: {
  heading: string;
  paragraphs: string[];
  /** Leave out when there is nothing for the reader to open. */
  button?: { label: string; url: string };
  steps?: string[];
  /** Short paragraphs shown after the button, under their own small heading (e.g. what happens next). */
  after?: { heading: string; paragraphs: string[] };
  /** Label and value pairs shown in a tinted box, e.g. a name and an email address. */
  facts?: [label: string, value: string][];
  footnote?: string;
  /** The small print under the rule. Defaults to the line for applicants. */
  footer?: string;
}): string {
  const font = "font-family:Roboto,'Helvetica Neue',Arial,sans-serif;";
  const p = (text: string) =>
    `<p style="${font}margin:0 0 16px;font-size:18px;line-height:1.5;color:#202126;">${escapeHtml(text)}</p>`;
  const steps = message.steps?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;">${message.steps.map((step, i) => `
        <tr>
          <td valign="top" style="padding:0 12px 10px 0;">
            <div style="${font}width:30px;height:30px;border-radius:15px;background:#27282d;color:#ffffff;font-size:15px;font-weight:700;line-height:30px;text-align:center;">${i + 1}</div>
          </td>
          <td valign="top" style="${font}padding:3px 0 12px;font-size:17px;line-height:1.45;color:#202126;">${escapeHtml(step)}</td>
        </tr>`).join('')}</table>`
    : '';
  const facts = message.facts?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 20px;background:#f5f5f6;border-radius:10px;">${message.facts.map(([label, value]) => `
        <tr>
          <td style="${font}padding:12px 16px 0;font-size:14px;font-weight:700;color:#56585f;">${escapeHtml(label)}</td>
        </tr>
        <tr>
          <td style="${font}padding:2px 16px 12px;font-size:18px;font-weight:700;line-height:1.35;color:#202126;word-break:break-word;">${escapeHtml(value)}</td>
        </tr>`).join('')}</table>`
    : '';
  const button = message.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;"><tr>
          <td style="border-radius:8px;background:#d21e33;">
            <a href="${escapeHtml(message.button.url)}" style="${font}display:inline-block;padding:16px 30px;font-size:19px;font-weight:700;color:#ffffff;text-decoration:none;">${escapeHtml(message.button.label)}</a>
          </td>
        </tr></table>`
    : '';
  const after = message.after
    ? `<h2 style="${font}margin:6px 0 10px;font-size:19px;line-height:1.3;color:#202126;">${escapeHtml(message.after.heading)}</h2>${message.after.paragraphs.map(p).join('')}`
    : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f6;">
  <tr><td align="center" style="padding:16px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;">
      <tr><td style="background:#27282d;padding:22px 24px;border-bottom:4px solid #d21e33;">
        <img src="${env.siteUrl}/brand/onside-coaching-reverse.png" width="140" alt="Onside Coaching" style="display:block;border:0;width:140px;height:auto;">
      </td></tr>
      <tr><td style="padding:26px 24px 8px;">
        <h1 style="${font}margin:0 0 16px;font-size:27px;line-height:1.2;color:#202126;">${escapeHtml(message.heading)}</h1>
        ${message.paragraphs.map(p).join('')}
        ${facts}
        ${steps}
        ${button}
        ${after}
        ${message.footnote ? `<p style="${font}margin:0 0 16px;font-size:15px;line-height:1.5;color:#56585f;">${escapeHtml(message.footnote)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:16px 24px 22px;border-top:1px solid #e8e9ec;">
        <p style="${font}margin:0;font-size:14px;line-height:1.5;color:#56585f;">${escapeHtml(message.footer ?? 'Onside Coaching · Your details are only shared with the people handling your application.')}</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
