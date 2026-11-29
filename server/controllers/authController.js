import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import Admin from '../models/Admin.js';
import { publicAccount, accountStatus } from '../utils/accounts.js';

function hashResetCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

async function sendResetEmailIfConfigured(to, code) {
  if (!process.env.RESEND_API_KEY) return false;
  const from = process.env.EMAIL_FROM || 'Sellipi.lk <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'Sellipi.lk — Password Reset Code',
      html: `<p>Your Sellipi.lk password reset code is:</p><h2 style="letter-spacing:4px;color:#880404">${code}</h2><p>This code expires in 15 minutes. If you did not request a password reset, you can safely ignore this email.</p>`,
    }),
  });
  if (!res.ok) {
    throw new Error(`Email delivery failed (${res.status})`);
  }
  return true;
}

function session(account) {
  const token = jwt.sign({ id: String(account._id) }, process.env.JWT_SECRET, { expiresIn: '7d', algorithm: 'HS256' });
  return { token, user: publicAccount(account) };
}

export async function register(req, res, next) {
  try {
    const { username, email, password, role = 'user', institution = '' } = req.body;
    if (typeof username !== 'string' || !username.trim() || username.trim().length > 100 || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || typeof password !== 'string' || password.length < 6 || password.length > 200) {
      return res.status(400).json({ message: 'Enter a username, a valid email, and a password between 6 and 200 characters.' });
    }
    if (!['user', 'academic'].includes(role)) return res.status(400).json({ message: 'You can register as a normal user or an academic.' });
    if (typeof institution !== 'string' || institution.trim().length > 200 || (role === 'academic' && !institution.trim())) {
      return res.status(400).json({ message: 'Academic accounts must include their university or institution (up to 200 characters).' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const exists = await Admin.findOne({ $or: [{ email: normalizedEmail }, { username: username.trim() }] });
    if (exists) return res.status(409).json({ message: 'Username or email already taken.' });
    // Explicit allowlist: public registration can never create an admin or set status.
    const account = await Admin.create({ username: username.trim(), email: normalizedEmail, password, role, institution: role === 'academic' ? institution.trim() : '', status: 'active' });
    res.status(201).json(session(account));
  } catch (err) { next(err); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) return res.status(400).json({ message: 'Email and password are required.' });
    const account = await Admin.findOne({ email: email.trim().toLowerCase() });
    if (!account || !(await account.comparePassword(password))) return res.status(401).json({ message: 'Invalid credentials.' });
    if (accountStatus(account) !== 'active') return res.status(403).json({ message: 'Your account has been suspended. Please contact an administrator.', code: 'ACCOUNT_SUSPENDED' });
    res.json(session(account));
  } catch (err) { next(err); }
}

export function me(req, res) { res.json(publicAccount(req.user)); }

export async function forgotPassword(req, res, next) {
  try {
    const { email } = req.body;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const account = await Admin.findOne({ email: normalizedEmail });

    // Avoid leaking whether an account exists in production
    const genericMessage = 'If an account exists with that email, a 6-digit password reset code has been sent.';
    if (!account) {
      return res.json({ message: genericMessage });
    }
    if (accountStatus(account) !== 'active') {
      return res.status(403).json({ message: 'Your account has been suspended. Please contact an administrator.', code: 'ACCOUNT_SUSPENDED' });
    }

    const code = String(crypto.randomInt(100000, 1000000));
    account.resetPasswordTokenHash = hashResetCode(code);
    account.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
    await account.save();

    let emailSent = false;
    try {
      emailSent = await sendResetEmailIfConfigured(normalizedEmail, code);
    } catch (mailErr) {
      console.error(`Password reset email failed for ${normalizedEmail}: ${mailErr.message}`);
    }

    if (!emailSent) {
      console.log(`[Password Reset] Reset code for ${normalizedEmail}: ${code} (valid for 15 minutes)`);
    }

    const isDev = process.env.NODE_ENV !== 'production';
    res.json({
      message: emailSent
        ? 'A 6-digit password reset code has been sent to your email address.'
        : isDev
          ? 'Password reset code generated (valid for 15 minutes).'
          : genericMessage,
      ...(!emailSent && isDev ? { devResetCode: code } : {}),
    });
  } catch (err) { next(err); }
}

export async function resetPassword(req, res, next) {
  try {
    const { email, code, newPassword } = req.body;
    if (
      typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof code !== 'string' || !/^\d{6}$/.test(code.trim()) ||
      typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 200
    ) {
      return res.status(400).json({ message: 'Enter your email, the 6-digit reset code, and a new password (at least 6 characters).' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const account = await Admin.findOne({ email: normalizedEmail });
    if (!account || !account.resetPasswordTokenHash || !account.resetPasswordExpires) {
      return res.status(400).json({ message: 'Invalid or expired password reset code.' });
    }
    if (accountStatus(account) !== 'active') {
      return res.status(403).json({ message: 'Your account has been suspended. Please contact an administrator.', code: 'ACCOUNT_SUSPENDED' });
    }
    if (new Date(account.resetPasswordExpires).getTime() < Date.now()) {
      account.resetPasswordTokenHash = null;
      account.resetPasswordExpires = null;
      await account.save();
      return res.status(400).json({ message: 'This reset code has expired. Please request a new one.' });
    }

    const candidateHash = Buffer.from(hashResetCode(code.trim()), 'hex');
    const storedHash = Buffer.from(account.resetPasswordTokenHash, 'hex');
    if (candidateHash.length !== storedHash.length || !crypto.timingSafeEqual(candidateHash, storedHash)) {
      return res.status(400).json({ message: 'Invalid or expired password reset code.' });
    }

    account.password = newPassword;
    account.resetPasswordTokenHash = null;
    account.resetPasswordExpires = null;
    await account.save();

    res.json({ message: 'Your password has been reset successfully. You can now sign in with your new password.' });
  } catch (err) { next(err); }
}
