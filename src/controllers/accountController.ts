import { Request, Response } from 'express';
import pool from '../db';
import { consumeAuthToken, invalidateAuthTokens, issueAuthToken } from '../authTokens';
import { parseEmailInput, parsePasswordResetInput, parseTokenInput } from '../validation';
import { findUserByEmail } from '../users';
import { sendPasswordResetEmail, sendVerificationEmail } from '../emails';
import { hashPassword } from '../passwords';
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
