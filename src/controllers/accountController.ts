import { Request, Response } from 'express';
import pool from '../db';
import { consumeAuthToken, invalidateAuthTokens, issueAuthToken } from '../authTokens';
import { parseEmailInput, parsePasswordResetInput, parseTokenInput } from '../validation';
import { findUserByEmail } from '../users';
import { sendPasswordResetEmail, sendVerificationEmail } from '../emails';
import { hashPassword, verifyPassword } from '../passwords';
import { revokeAllSessions } from '../sessions';
import { recordAudit } from '../audit';

const GENERIC_VERIFY_SENT = 'If that address exists, a verification email has been sent.';
const GENERIC_RESET_SENT = 'If that address exists, a password reset email has been sent.';

export async function requestEmailVerification(req: Request, res: Response): Promise<void> {
  const parsed = parseEmailInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const user = await findUserByEmail(parsed.value.email);
  if (user && !user.emailVerified) {
    const token = await issueAuthToken(user.id, 'verify_email');
    if (token) {
      await sendVerificationEmail(user.email, token);
    }
  }

  // Same answer whether or not the address is registered.
  res.status(202).json({ message: GENERIC_VERIFY_SENT });
}

export async function confirmEmailVerification(req: Request, res: Response): Promise<void> {
  const parsed = parseTokenInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const userId = await consumeAuthToken(parsed.value.token, 'verify_email');
  if (!userId) {
    res.status(400).json({ error: 'Invalid or expired token.' });
    return;
  }

  await pool.query(
    'UPDATE users SET "emailVerifiedAt" = COALESCE("emailVerifiedAt", now()), "updatedAt" = now() WHERE id = $1',
    [userId],
  );
  res.json({ message: 'Email confirmed.' });
}

export async function requestPasswordReset(req: Request, res: Response): Promise<void> {
  const parsed = parseEmailInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const user = await findUserByEmail(parsed.value.email);
  if (user) {
    const token = await issueAuthToken(user.id, 'reset_password');
    if (token) {
      await sendPasswordResetEmail(user.email, token);
    }
  }

  // Same answer whether or not the address is registered.
  res.status(202).json({ message: GENERIC_RESET_SENT });
}

export async function confirmPasswordReset(req: Request, res: Response): Promise<void> {
  const parsed = parsePasswordResetInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const userId = await consumeAuthToken(parsed.value.token, 'reset_password');
  if (!userId) {
    res.status(400).json({ error: 'Invalid or expired token.' });
    return;
  }

  const passwordHash = await hashPassword(parsed.value.password);
  await pool.query('UPDATE users SET password = $1, "updatedAt" = now() WHERE id = $2', [
    passwordHash,
    userId,
  ]);
  // A reset is a recovery action: every device that was signed in must be out.
  await revokeAllSessions(userId);
  await invalidateAuthTokens(userId, 'reset_password');
  await recordAudit({ actorId: userId, action: 'password_reset' }, req);

  res.json({ message: 'Password updated. All sessions were signed out.' });
}

/**
 * Change the password from a signed-in device: the current password proves it
 * is the owner, and every other session is revoked so a leaked one dies.
 */
export async function changePassword(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!currentPassword || newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: 'currentPassword and a new password of 8-128 characters are required.' });
    return;
  }

  const result = await pool.query<{ password: string }>('SELECT password FROM users WHERE id = $1', [
    req.user.userId,
  ]);
  const hash = result.rows[0]?.password;
  if (!hash || !(await verifyPassword(currentPassword, hash))) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  await pool.query('UPDATE users SET password = $1, "updatedAt" = now() WHERE id = $2', [
    await hashPassword(newPassword),
    req.user.userId,
  ]);
  await invalidateAuthTokens(req.user.userId, 'reset_password');
  await recordAudit({ actorId: req.user.userId, action: 'password_change' }, req);

  res.json({ message: 'Password updated.' });
}

/** Change the display name shown in Congix products. */
export async function updateMe(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const raw = req.body?.name;
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name || name.length > 60) {
    res.status(400).json({ error: 'name must be 1-60 characters.' });
    return;
  }

  const result = await pool.query<{ id: string; email: string; name: string; role: string; emailVerified: boolean }>(
    `UPDATE users SET name = $2, "updatedAt" = now() WHERE id = $1
     RETURNING id, email, name, role, ("emailVerifiedAt" IS NOT NULL) AS "emailVerified"`,
    [req.user.userId, name],
  );

  res.json({ user: result.rows[0] });
}

/**
 * Delete the account and everything that belongs to it (sessions, codes,
 * learning data — all cascade). The password is required so a stolen token
 * alone cannot erase an account.
 */
export async function deleteAccount(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    res.status(400).json({ error: 'password is required.' });
    return;
  }

  const result = await pool.query<{ password: string }>('SELECT password FROM users WHERE id = $1', [
    req.user.userId,
  ]);
  const hash = result.rows[0]?.password;
  if (!hash || !(await verifyPassword(password, hash))) {
    res.status(400).json({ error: 'Password is incorrect.' });
    return;
  }

  await recordAudit({ actorId: req.user.userId, action: 'account_delete' }, req);
  await pool.query('DELETE FROM users WHERE id = $1', [req.user.userId]);
  res.status(204).end();
}
