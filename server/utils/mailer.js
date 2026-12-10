import nodemailer from 'nodemailer';

let cachedTransporter = null;
let cachedTransportKey = '';

function getSmtpTransporter() {
  const user = (process.env.SMTP_USER || '').trim();
  // Google App Passwords are often pasted with spaces (e.g. "abcd efgh ijkl mnop")
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '');
  if (!user || !pass) return null;

  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number.parseInt(process.env.SMTP_PORT || '465', 10) || 465;
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  const key = `${host}:${port}:${secure}:${user}:${pass.length}`;

  if (!cachedTransporter || cachedTransportKey !== key) {
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
    cachedTransportKey = key;
  }

  return { transporter: cachedTransporter, user };
}

function buildResetEmailHtml(code) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e5d5d5; border-radius: 12px; background: #ffffff;">
      <h2 style="margin: 0 0 12px; color: #880404;">Sellipi.lk — Password Reset</h2>
      <p style="color: #333; font-size: 14px; line-height: 1.6;">
        Use the 6-digit verification code below to reset your Sellipi.lk account password:
      </p>
      <div style="margin: 20px 0; padding: 16px; text-align: center; background: #fdf5f5; border: 1px dashed #880404; border-radius: 10px;">
        <span style="font-size: 30px; font-weight: 700; letter-spacing: 6px; color: #880404;">${code}</span>
      </div>
      <p style="color: #666; font-size: 13px; line-height: 1.5;">
        This code expires in <strong>15 minutes</strong>. If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
  `.trim();
}

/**
 * Sends a 6-digit password reset email using:
 *   1. Gmail / SMTP (`SMTP_USER` + `SMTP_PASS`) via Nodemailer (primary), OR
 *   2. Resend API (`RESEND_API_KEY`) as fallback.
 *
 * Returns `true` if an email was sent, or `false` if no email provider is configured.
 */
export async function sendPasswordResetEmail(to, code) {
  const subject = 'Sellipi.lk — Password Reset Code';
  const html = buildResetEmailHtml(code);
  const text = `Your Sellipi.lk password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a password reset, you can safely ignore this email.`;

  // 1. Primary: Gmail / custom SMTP via Nodemailer
  const smtp = getSmtpTransporter();
  if (smtp) {
    const from = (process.env.EMAIL_FROM || `Sellipi.lk <${smtp.user}>`).trim();
    await smtp.transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
    });
    return true;
  }

  // 2. Fallback: Resend API
  if (process.env.RESEND_API_KEY) {
    const from = process.env.EMAIL_FROM || 'Sellipi.lk <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!res.ok) {
      throw new Error(`Resend email delivery failed (${res.status})`);
    }
    return true;
  }

  return false;
}
