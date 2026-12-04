import { Request, Response } from 'express';
import pool from '../db';
import { verifyPassword } from '../passwords';
import { createSession } from '../sessions';
import { sessionContext } from '../requestContext';
import { accessTokenResponse, readTwoFactorTicket } from '../tokens';
import {
  consumeLoginTicket,
  consumeRecoveryCode,
  disableTotp,
  enableTotp,
  getTwoFactorState,
  startTotpSetup,
} from '../twoFactor';
import { totpUri, verifyTotp } from '../totp';
import { findPublicUser, isUserBlocked } from '../users';
import { recordAudit } from '../audit';
import {
  parseTwoFactorCodeInput,
  parseTwoFactorDisableInput,
  parseTwoFactorVerifyInput,
} from '../validation';

/** Lets the web UI show the right 2FA state without starting a new setup. */
export async function twoFactorStatus(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const state = await getTwoFactorState(req.user.userId);
  res.json({ enabled: state.enabled });
}

export async function setupTwoFactor(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const state = await getTwoFactorState(req.user.userId);
  if (state.enabled) {
    res.status(409).json({ error: 'Two-factor authentication is already enabled.' });
    return;
  }

  const secret = await startTotpSetup(req.user.userId);
  res.json({ secret, otpauthUrl: totpUri(secret, req.user.email) });
}

export async function enableTwoFactor(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = parseTwoFactorCodeInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const state = await getTwoFactorState(req.user.userId);
  if (state.enabled) {
    res.status(409).json({ error: 'Two-factor authentication is already enabled.' });
    return;
  }
  if (!state.secret) {
    res.status(400).json({ error: 'Start two-factor setup first.' });
    return;
  }
  if (!verifyTotp(state.secret, parsed.value.code)) {
    res.status(400).json({ error: 'Invalid verification code.' });
    return;
  }

  const recoveryCodes = await enableTotp(req.user.userId);
  await recordAudit({ actorId: req.user.userId, action: '2fa_enabled' }, req);
  res.json({
    message: 'Two-factor authentication enabled.',
    // Shown once: only hashes are stored, so they cannot be retrieved later.
    recoveryCodes,
  });
}

export async function disableTwoFactor(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const parsed = parseTwoFactorDisableInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const result = await pool.query<{ password: string }>('SELECT password FROM users WHERE id = $1', [
    req.user.userId,
  ]);
  const row = result.rows[0];
  if (!row || !(await verifyPassword(parsed.value.password, row.password))) {
    res.status(401).json({ error: 'Invalid password.' });
    return;
  }

  const state = await getTwoFactorState(req.user.userId);
  if (!state.enabled || !state.secret) {
    res.status(400).json({ error: 'Two-factor authentication is not enabled.' });
    return;
  }

  const code = parsed.value.code;
  const validCode = verifyTotp(state.secret, code) || (await consumeRecoveryCode(req.user.userId, code));
  if (!validCode) {
    res.status(400).json({ error: 'Invalid verification code.' });
    return;
  }

  await disableTotp(req.user.userId);
  await recordAudit({ actorId: req.user.userId, action: '2fa_disabled' }, req);
  res.json({ message: 'Two-factor authentication disabled.' });
}

export async function verifyTwoFactor(req: Request, res: Response): Promise<void> {
  const parsed = parseTwoFactorVerifyInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const ticket = readTwoFactorTicket(parsed.value.ticket);
  if (!ticket) {
    res.status(401).json({ error: 'Invalid or expired login ticket.' });
    return;
  }

  // Consumed before the code check: a ticket can never be replayed.
  if (!(await consumeLoginTicket(ticket.jti, ticket.userId))) {
    res.status(401).json({ error: 'Invalid or expired login ticket.' });
    return;
  }

  const userId = ticket.userId;

  const user = await findPublicUser(userId);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired login ticket.' });
    return;
  }

  if (await isUserBlocked(userId)) {
    res.status(403).json({ error: 'Account is blocked.' });
    return;
  }

  const state = await getTwoFactorState(userId);
  if (!state.enabled || !state.secret) {
    res.status(401).json({ error: 'Invalid or expired login ticket.' });
    return;
  }

  const code = parsed.value.code;
  const validCode = verifyTotp(state.secret, code) || (await consumeRecoveryCode(userId, code));
  if (!validCode) {
    res.status(400).json({ error: 'Invalid verification code.' });
    return;
  }

  const session = await createSession(userId, sessionContext(req));
  await recordAudit({ actorId: userId, action: 'login' }, req);
  res.json(accessTokenResponse(user, session.id, session.refreshToken));
}
