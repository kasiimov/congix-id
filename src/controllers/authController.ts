import { Request, Response } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import pool from '../db';
import { config } from '../config';
import {
  parseLoginInput,
  parseRefreshInput,
  parseRegisterInput,
  parseSessionId,
} from '../validation';
import {
  createSession,
  listSessions,
  revokeAllSessions,
  revokeSessionByToken,
  revokeUserSession,
  rotateSession,
  SessionContext,
} from '../sessions';
import { issueAuthToken } from '../authTokens';
import { sendVerificationEmail } from '../emails';
import { equalizeFailedLogin, hashPassword, verifyPassword } from '../passwords';
import { findPublicUser, PublicUser, toPublicUser, USER_FIELDS } from '../users';

interface UserRow extends PublicUser {
  password: string;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function sessionContext(req: Request): SessionContext {
  return { userAgent: req.get('user-agent') ?? null, ip: req.ip ?? null };
}

function signAccessToken(user: PublicUser, sessionId: string): string {
  return jwt.sign(
    { userId: user.id, email: user.email, role: user.role, sid: sessionId },
    config.jwtSecret,
    { expiresIn: config.accessTokenTtl as SignOptions['expiresIn'] },
  );
}

function tokenResponse(user: PublicUser, sessionId: string, refreshToken: string) {
  return {
    token: signAccessToken(user, sessionId),
    refreshToken,
    expiresIn: config.accessTokenTtl,
    user,
  };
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
    ...tokenResponse(user, session.id, session.refreshToken),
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
    `SELECT password, ${USER_FIELDS} FROM users WHERE email = $1`,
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

  const user = toPublicUser(row);
  const session = await createSession(user.id, sessionContext(req));
  res.json(tokenResponse(user, session.id, session.refreshToken));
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

  res.json(tokenResponse(user, rotated.session.id, rotated.session.refreshToken));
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

  const sessionId = parseSessionId(req.params.id);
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

  res.json({ user });
}
