import 'server-only';
import { env } from '@/lib/env';
import { escapeHtml } from '@/lib/email';

/**
 * Onside-branded email: charcoal header with the logo and red rule, a heading, short
 * paragraphs, one button and a small footer. Table layout and inline styles, because
 * email apps ignore stylesheets. All text passed in is escaped here.
 */
export function brandedEmail(message: {
  heading: string;
  paragraphs: string[];
  button: { label: string; url: string };
  steps?: string[];
  footnote?: string;
}): string {
  const font = "font-family:Roboto,'Helvetica Neue',Arial,sans-serif;";
  const p = (text: string) =>
    `<p style="${font}margin:0 0 14px;font-size:16px;line-height:1.55;color:#202126;">${escapeHtml(text)}</p>`;
  const steps = message.steps?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;">${message.steps.map((step, i) => `
        <tr>
          <td valign="top" style="padding:0 12px 10px 0;">
            <div style="${font}width:26px;height:26px;border-radius:13px;background:#27282d;color:#ffffff;font-size:13px;font-weight:700;line-height:26px;text-align:center;">${i + 1}</div>
          </td>
          <td valign="top" style="${font}padding:3px 0 10px;font-size:15px;line-height:1.45;color:#202126;">${escapeHtml(step)}</td>
        </tr>`).join('')}</table>`
    : '';
  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f5f5f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f6;">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:100%;background:#ffffff;border-radius:14px;overflow:hidden;">
      <tr><td style="background:#27282d;padding:22px 28px;border-bottom:4px solid #d21e33;">
        <img src="${env.siteUrl}/brand/onside-coaching-reverse.png" width="120" alt="Onside Coaching" style="display:block;border:0;width:120px;height:auto;">
      </td></tr>
      <tr><td style="padding:28px 28px 8px;">
        <h1 style="${font}margin:0 0 14px;font-size:24px;line-height:1.25;color:#202126;">${escapeHtml(message.heading)}</h1>
        ${message.paragraphs.map(p).join('')}
        ${steps}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;"><tr>
          <td style="border-radius:8px;background:#d21e33;">
            <a href="${escapeHtml(message.button.url)}" style="${font}display:inline-block;padding:13px 24px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;">${escapeHtml(message.button.label)}</a>
          </td>
        </tr></table>
        ${message.footnote ? `<p style="${font}margin:0 0 14px;font-size:13px;line-height:1.5;color:#56585f;">${escapeHtml(message.footnote)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:16px 28px 22px;border-top:1px solid #e8e9ec;">
        <p style="${font}margin:0;font-size:12px;line-height:1.5;color:#56585f;">Onside Coaching · Your details are only shared with the people handling your application.</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
