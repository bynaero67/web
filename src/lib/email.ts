import { Resend } from 'resend';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailSendResult {
  sent: boolean;
  provider: 'resend' | 'preview';
  messageId?: string;
  error?: string;
}

function getResendClient(): Resend | null {
  const apiKey = process.env['RESEND_API_KEY']?.trim();
  if (!apiKey) return null;
  return new Resend(apiKey);
}

function getFromAddress(): string {
  return process.env['EMAIL_FROM']?.trim() || 'Naero <onboarding@resend.dev>';
}

function renderNaeroEmailFrame(options: {
  heading: string;
  preheader: string;
  bodyHtml: string;
  footerNote: string;
}): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(options.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#080808;color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(options.preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#080808;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#111111;border:1px solid #262626;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 20px 32px;border-bottom:1px solid #1f1f1f;">
                <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">NAERO</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:600;letter-spacing:-0.02em;color:#ffffff;">
                  ${escapeHtml(options.heading)}
                </h1>
                ${options.bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 28px 32px;border-top:1px solid #1f1f1f;color:#71717a;font-size:12px;line-height:1.6;">
                ${escapeHtml(options.footerNote)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendWithTimeout<T>(promise: Promise<T>, ms = 6000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`Email delivery timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function sendVerificationOtpEmail(input: {
  to: string;
  username: string;
  code: string;
}): Promise<EmailSendResult> {
  const client = getResendClient();
  if (!client) {
    return { sent: false, provider: 'preview' };
  }

  const html = renderNaeroEmailFrame({
    heading: 'Verify your Naero account',
    preheader: `Your 6-digit Naero verification code is ${input.code}`,
    bodyHtml: `
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#dbdbdb;">
        Hello ${escapeHtml(input.username)}, enter the six-digit verification code below to activate your Naero account. This code expires in 10 minutes.
      </p>
      <div style="margin:24px 0;padding:18px 24px;background-color:#151515;border:1px solid #262626;border-radius:10px;text-align:center;">
        <span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:30px;font-weight:700;letter-spacing:0.28em;color:#ffffff;">
          ${escapeHtml(input.code)}
        </span>
      </div>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#a1a1aa;">
        If you did not create a Naero account, you can safely ignore this message.
      </p>
    `,
    footerNote: 'Naero Security · Never share your verification code with anyone.',
  });

  try {
    const { data, error } = await sendWithTimeout(
      client.emails.send({
        from: getFromAddress(),
        to: input.to,
        subject: `${input.code} is your Naero verification code`,
        html,
      })
    );
    if (error) {
      console.error('Resend OTP delivery error:', error.message);
      return { sent: false, provider: 'resend', error: error.message };
    }
    return { sent: true, provider: 'resend', messageId: data?.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Email delivery failed';
    console.error('Resend OTP exception:', message);
    return { sent: false, provider: 'resend', error: message };
  }
}

export async function sendPasswordResetEmail(input: {
  to: string;
  username: string;
  resetUrl: string;
}): Promise<EmailSendResult> {
  const client = getResendClient();
  if (!client) {
    return { sent: false, provider: 'preview' };
  }

  const safeUrl = input.resetUrl.startsWith('http://') || input.resetUrl.startsWith('https://')
    ? input.resetUrl
    : '#';

  const html = renderNaeroEmailFrame({
    heading: 'Reset your Naero password',
    preheader: 'Use this single-use link to reset your Naero password.',
    bodyHtml: `
      <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#dbdbdb;">
        Hello ${escapeHtml(input.username)}, we received a request to reset the password for your Naero account. This link is single-use and expires in 15 minutes.
      </p>
      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0;">
        <tr>
          <td style="border-radius:8px;background-color:#ffffff;">
            <a href="${escapeHtml(safeUrl)}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#080808;text-decoration:none;">
              Reset Password
            </a>
          </td>
        </tr>
      </table>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#a1a1aa;">
        If you did not request a password reset, no action is needed and your password remains unchanged.
      </p>
    `,
    footerNote: 'Naero Security · Single-use password reset token.',
  });

  try {
    const { data, error } = await sendWithTimeout(
      client.emails.send({
        from: getFromAddress(),
        to: input.to,
        subject: 'Reset your Naero password',
        html,
      })
    );
    if (error) {
      console.error('Resend reset delivery error:', error.message);
      return { sent: false, provider: 'resend', error: error.message };
    }
    return { sent: true, provider: 'resend', messageId: data?.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Email delivery failed';
    console.error('Resend reset exception:', message);
    return { sent: false, provider: 'resend', error: message };
  }
}

export interface SupportEmailTemplateInput {
  recipientUsername?: string | null;
  category: string;
  headline: string;
  summary: string;
  messageLabel: string;
  messageBody: string;
  noteLabel?: string | null;
  noteBody?: string | null;
  footerNote?: string | null;
}

function formatParagraphsHtml(raw: string): string {
  return escapeHtml(raw.trim()).replace(/\r?\n/g, '<br />');
}

export function renderNaeroSupportEmailHtml(input: SupportEmailTemplateInput): string {
  const category = (input.category || 'SUPPORT').trim().toUpperCase().slice(0, 40);
  const headline = input.headline.trim();
  const summary = input.summary.trim();
  const messageLabel = (input.messageLabel || 'MESSAGE').trim().toUpperCase().slice(0, 48);
  const messageBody = input.messageBody.trim();
  const noteLabel = (input.noteLabel || 'NOTE FROM THE TEAM').trim().toUpperCase().slice(0, 48);
  const noteBody = (input.noteBody || '').trim();
  const footerNote =
    (input.footerNote || 'Naero Support · Reply directly to this email if you need anything else.').trim();

  const noteCardHtml = noteBody
    ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:16px;background-color:#151517;border:1px solid #26262a;border-left:3px solid #71717a;border-radius:10px;">
        <tr>
          <td style="padding:18px 20px;">
            <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#a1a1aa;">
              ${escapeHtml(noteLabel)}
            </p>
            <p style="margin:0;font-size:14px;line-height:1.65;color:#d4d4d8;">
              ${formatParagraphsHtml(noteBody)}
            </p>
          </td>
        </tr>
      </table>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(headline)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#050506;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(summary || headline)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#050506;padding:32px 16px 48px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;">
            <tr>
              <td style="padding:0 0 18px 4px;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="width:26px;height:26px;background-color:#ffffff;border-radius:6px;text-align:center;vertical-align:middle;font-size:15px;font-weight:900;color:#050506;line-height:26px;">
                      N
                    </td>
                    <td style="padding-left:10px;font-size:19px;font-weight:800;letter-spacing:-0.03em;color:#ffffff;">
                      Naero<span style="color:#71717a;font-weight:600;"> Support</span>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#0c0c0e;border:1px solid #242428;border-radius:14px;overflow:hidden;">
            <!-- Monochrome white top strip -->
            <tr>
              <td style="height:4px;background-color:#ffffff;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:36px 36px 32px 36px;">
                <p style="margin:0 0 12px 0;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#a1a1aa;">
                  ${escapeHtml(category)}
                </p>
                <h1 style="margin:0 0 16px 0;font-size:28px;font-weight:800;letter-spacing:-0.03em;line-height:1.2;color:#ffffff;">
                  ${escapeHtml(headline)}
                </h1>
                ${
                  summary
                    ? `<p style="margin:0 0 26px 0;font-size:15px;line-height:1.65;color:#d4d4d8;">${formatParagraphsHtml(summary)}</p>`
                    : `<div style="height:10px;font-size:0;line-height:0;">&nbsp;</div>`
                }

                <!-- Primary message callout (white left border on dark surface) -->
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#151517;border:1px solid #26262a;border-left:3px solid #ffffff;border-radius:10px;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <p style="margin:0 0 8px 0;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#ffffff;">
                        ${escapeHtml(messageLabel)}
                      </p>
                      <p style="margin:0;font-size:14px;line-height:1.65;color:#e4e4e7;">
                        ${formatParagraphsHtml(messageBody)}
                      </p>
                    </td>
                  </tr>
                </table>

                ${noteCardHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 36px 24px 36px;background-color:#080809;border-top:1px solid #1f1f23;color:#71717a;font-size:12px;line-height:1.6;">
                ${escapeHtml(footerNote)}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendSupportEmail(input: {
  to: string;
  recipientUsername?: string | null;
  apiKey?: string | null;
  fromEmail: string;
  fromName?: string | null;
  replyTo?: string | null;
  category: string;
  headline: string;
  summary: string;
  messageLabel: string;
  messageBody: string;
  noteLabel?: string | null;
  noteBody?: string | null;
}): Promise<EmailSendResult & { resolvedFrom: string }> {
  const cleanName = (input.fromName || 'Naero Support').trim().replace(/[<>"]/g, '');
  const cleanEmail = input.fromEmail.trim() || 'onboarding@resend.dev';
  const resolvedFrom = `${cleanName} <${cleanEmail}>`;
  const effectiveKey = input.apiKey?.trim() || process.env['RESEND_API_KEY']?.trim() || '';

  if (!effectiveKey) {
    return {
      sent: false,
      provider: 'preview',
      resolvedFrom,
      error: 'No Resend API key configured for Support Inbox or environment (RESEND_API_KEY).',
    };
  }

  const client = new Resend(effectiveKey);
  const html = renderNaeroSupportEmailHtml({
    recipientUsername: input.recipientUsername,
    category: input.category,
    headline: input.headline,
    summary: input.summary,
    messageLabel: input.messageLabel,
    messageBody: input.messageBody,
    noteLabel: input.noteLabel,
    noteBody: input.noteBody,
  });

  const plainLines = [
    `${(input.category || 'SUPPORT').toUpperCase()} — ${input.headline}`,
    '',
    input.summary ? `${input.summary}\n` : '',
    `${(input.messageLabel || 'MESSAGE').toUpperCase()}:`,
    input.messageBody,
    '',
    input.noteBody ? `${(input.noteLabel || 'NOTE FROM THE TEAM').toUpperCase()}:\n${input.noteBody}\n` : '',
    '— Naero Support',
  ];

  try {
    const { data, error } = await sendWithTimeout(
      client.emails.send({
        from: resolvedFrom,
        to: input.to.trim(),
        ...(input.replyTo?.trim() ? { replyTo: input.replyTo.trim() } : {}),
        subject: input.headline.trim(),
        html,
        text: plainLines.filter((l) => l !== undefined).join('\n').trim(),
      })
    );
    if (error) {
      console.error('Resend support email delivery error:', error.message);
      return { sent: false, provider: 'resend', resolvedFrom, error: error.message };
    }
    return { sent: true, provider: 'resend', resolvedFrom, messageId: data?.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Support email delivery failed';
    console.error('Resend support email exception:', message);
    return { sent: false, provider: 'resend', resolvedFrom, error: message };
  }
}

export async function sendSupportReportEmail(input: {
  ticketCode: string;
  to?: string;
  apiKey?: string | null;
  fromEmail?: string | null;
  fromName?: string | null;
  reporterEmail: string;
  reporterName: string;
  discordHandle?: string | null;
  problemCategory: string;
  problemTitle: string;
  gameOrScript?: string | null;
  details: string;
}): Promise<EmailSendResult & { targetEmail: string }> {
  const targetEmail = (
    input.to?.trim() ||
    process.env['SUPPORT_INBOX_EMAIL']?.trim() ||
    'support@naero.cyou'
  ).toLowerCase();
  const cleanName = (input.fromName || 'Naero Support Portal').trim().replace(/[<>"]/g, '');
  const cleanFromEmail = input.fromEmail?.trim() || process.env['EMAIL_FROM']?.trim() || 'onboarding@resend.dev';
  const resolvedFrom = `${cleanName} <${cleanFromEmail}>`;
  const effectiveKey = input.apiKey?.trim() || process.env['RESEND_API_KEY']?.trim() || '';

  if (!effectiveKey) {
    return {
      sent: false,
      provider: 'preview',
      targetEmail,
      error: 'Email service (RESEND_API_KEY) is not configured yet. Report was saved to the Fortress Admin Support Reports queue.',
    };
  }

  const client = new Resend(effectiveKey);
  const subject = `[${input.ticketCode}] ${input.problemTitle.slice(0, 96)}`;
  const metaLines = [
    `Ticket Code: ${input.ticketCode}`,
    `Source: Website Support Form`,
    `Category: ${input.problemCategory}`,
    `Reporter: ${input.reporterName} <${input.reporterEmail}>`,
    input.discordHandle ? `Discord / Handle: ${input.discordHandle}` : null,
    input.gameOrScript ? `Game / Script: ${input.gameOrScript}` : null,
  ].filter(Boolean) as string[];

  const html = renderNaeroSupportEmailHtml({
    category: `WEBSITE REPORT · ${input.problemCategory.toUpperCase()}`,
    headline: input.problemTitle,
    summary: `New support report ${input.ticketCode} submitted from the NAERO website.`,
    messageLabel: 'REPORT DETAILS',
    messageBody: input.details,
    noteLabel: 'REPORTER & METADATA',
    noteBody: metaLines.join('\n'),
    footerNote: `Reply directly to this email to respond to ${input.reporterEmail} · Saved in Fortress Admin Support Reports.`,
  });

  const text = [
    `NAERO WEBSITE SUPPORT REPORT (${input.ticketCode})`,
    ...metaLines,
    '',
    'DETAILS:',
    input.details,
  ].join('\n');

  try {
    const { data, error } = await sendWithTimeout(
      client.emails.send({
        from: resolvedFrom,
        to: targetEmail,
        replyTo: input.reporterEmail,
        subject,
        html,
        text,
      })
    );
    if (error) {
      console.error('Resend support report delivery error:', error.message);
      return { sent: false, provider: 'resend', targetEmail, error: error.message };
    }
    return { sent: true, provider: 'resend', targetEmail, messageId: data?.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Support report delivery failed';
    console.error('Resend support report exception:', message);
    return { sent: false, provider: 'resend', targetEmail, error: message };
  }
}
