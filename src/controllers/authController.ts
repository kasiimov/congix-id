import { Request, Response } from 'express';
import pool from '../db';
import { parseLoginInput, parseRefreshInput, parseRegisterInput, parseUuid } from '../validation';
import {
  createSession,
  listSessions,
  revokeAllSessions,
  revokeSessionByToken,
  revokeUserSession,
  rotateSession,
} from '../sessions';
import { issueAuthToken } from '../authTokens';
import { sendVerificationEmail } from '../emails';
import { equalizeFailedLogin, hashPassword, verifyPassword } from '../passwords';
import { findPublicUser, PublicUser, toPublicUser, USER_FIELDS } from '../users';
import { accessTokenResponse } from '../tokens';
import { createLoginTicket } from '../twoFactor';
import { sessionContext } from '../requestContext';
import { recordAudit } from '../audit';
import { scopesForRole } from '../scopes';

interface UserRow extends PublicUser {
  password: string;
  twoFactorEnabled: boolean;
  blocked: boolean;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

export async function register(req: Request, res: Response): Promise<void> {
  const parsed = parseRegisterInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const { email, password, name, role } = parsed.value;
  const passwordHash = await hashPassword(password);

  let user: PublicUser;
  try {
    const result = await pool.query<PublicUser>(
      `INSERT INTO users (email, password, name, role) VALUES ($1, $2, $3, $4)
       RETURNING ${USER_FIELDS}`,
      [email, passwordHash, name, role],
    );
    user = toPublicUser(result.rows[0]);
  } catch (error) {
    // Unique index on users.email, so a race between two registrations is reported as a conflict.
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: 'Email is already registered.' });
      return;
    }
    throw error;
  }

  const session = await createSession(user.id, sessionContext(req));
  const verificationToken = await issueAuthToken(user.id, 'verify_email');
  if (verificationToken) {
    await sendVerificationEmail(user.email, verificationToken);
  }

  res.status(201).json({
    message: 'User registered successfully.',
    ...accessTokenResponse(user, session.id, session.refreshToken),
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = parseLoginInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const { email, password } = parsed.value;
  const result = await pool.query<UserRow>(
    `SELECT password, ("totpEnabledAt" IS NOT NULL) AS "twoFactorEnabled",
            ("blockedAt" IS NOT NULL) AS blocked, ${USER_FIELDS}
       FROM users WHERE email = $1`,
    [email],
  );
  const row = result.rows[0];

  if (!row) {
    await equalizeFailedLogin(password);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (!(await verifyPassword(password, row.password))) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  // Checked after the password so a blocked state is not disclosed to strangers.
  if (row.blocked) {
    res.status(403).json({ error: 'Account is blocked.' });
    return;
  }

  const user = toPublicUser(row);
  if (row.twoFactorEnabled) {
    // No session yet: the password only bought a single-use short-lived ticket.
    res.json({ twoFactorRequired: true, ticket: await createLoginTicket(user.id) });
    return;
  }

  const session = await createSession(user.id, sessionContext(req));
  await recordAudit({ actorId: user.id, action: 'login' }, req);
  res.json(accessTokenResponse(user, session.id, session.refreshToken));
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const parsed = parseRefreshInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const rotated = await rotateSession(parsed.value.refreshToken, sessionContext(req));
  if (!rotated) {
    res.status(401).json({ error: 'Invalid or expired refresh token.' });
    return;
  }

  const user = await findPublicUser(rotated.userId);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired refresh token.' });
    return;
  }

  res.json(accessTokenResponse(user, rotated.session.id, rotated.session.refreshToken));
}

export async function logout(req: Request, res: Response): Promise<void> {
  const parsed = parseRefreshInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  // Idempotent: revoking an already unknown token still means "signed out".
  await revokeSessionByToken(parsed.value.refreshToken);
  res.status(204).end();
}

export async function logoutAll(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  await revokeAllSessions(req.user.userId);
  res.status(204).end();
}

export async function listUserSessions(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const sessions = await listSessions(req.user.userId);
  res.json({
    sessions: sessions.map((session) => ({
      ...session,
      current: session.id === req.user?.sessionId,
    })),
  });
}

export async function revokeSession(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const sessionId = parseUuid(req.params.id);
  if (!sessionId) {
    res.status(400).json({ error: 'Invalid session id.' });
    return;
  }

  const revoked = await revokeUserSession(req.user.userId, sessionId);
  if (!revoked) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }

  res.status(204).end();
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const user = await findPublicUser(req.user.userId);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  res.json({ user, scopes: scopesForRole(user.role) });
}
