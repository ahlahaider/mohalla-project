// Email codes for customers: signing up and "forgot PIN".
// Gmail delivers the code (through an App Password); the API makes the code and
// only ever stores its hash. Never return a real code to the app or log it.
import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { httpError } from './http.js';

export function normaliseEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

// "s***@gmail.com": enough for the person to recognise their address on screen.
export const maskEmail = (email) => {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 1)}***@${domain}`;
};

// Returns { demo: true } when nothing was sent (OTP_EMAIL_MODE=demo, for testing
// without a Gmail account); the screen then shows the code instead.
export async function sendEmailCode(email, code) {
  if (config.otp.emailMode === 'demo') return { demo: true };
  const { user, appPassword } = config.gmail;
  if (!user || !appPassword) {
    throw httpError(503, 'Email verification is not set up yet. Please contact Mohalla.', { code: 'email_not_configured' });
  }
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass: appPassword.replace(/\s/g, '') }, // Google shows it with spaces
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  try {
    await transport.sendMail({
      from: { name: 'Mohalla', address: user },
      to: email,
      subject: `Your Mohalla code: ${code}`,
      text: `Your Mohalla code is ${code}.\nAap ka Mohalla code ${code} hai.\n\n`
        + 'It works for 10 minutes. Do not share it with anyone.\n'
        + 'Yeh code 10 minute tak chalega. Kisi ko na batayein.\n\n'
        + 'If you did not ask for this code, you can ignore this email.',
    });
    return { demo: false };
  } catch (err) {
    console.error('[otp] Email could not be sent:', err.code || 'SMTP_ERROR');
    throw httpError(502, 'We could not send the email. Please try again.', { code: 'email_send_failed' });
  } finally {
    transport.close();
  }
}
