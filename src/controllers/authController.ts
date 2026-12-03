import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import pool from '../db';
import { config } from '../config';
import { parseLoginInput, parseRefreshInput, parseRegisterInput, parseSessionId } from '../validation';
import {
  createSession,
  listSessions,
  revokeAllSessions,
  revokeSessionByToken,
  revokeUserSession,
  rotateSession,
  SessionContext,
} from '../sessions';

const BCRYPT_ROUNDS = 12;
// Compared against when the email is unknown, so "no such user" and "wrong
// password" take the same time and cannot be told apart by timing.
const UNKNOWN_USER_HASH = bcrypt.hashSync('congix-id-unknown-user', BCRYPT_ROUNDS);

interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
}

interface UserRow extends PublicUser {
  password: string;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function toPublicUser(user: PublicUser): PublicUser {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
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

async function findPublicUser(userId: string): Promise<PublicUser | undefined> {
  const result = await pool.query<PublicUser>(
    'SELECT id, email, name, role FROM users WHERE id = $1',
    [userId],
  );
  return result.rows[0];
}

export async function register(req: Request, res: Response): Promise<void> {
  const parsed = parseRegisterInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const { email, password, name, role } = parsed.value;
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  let user: PublicUser;
  try {
    const result = await pool.query<PublicUser>(
      'INSERT INTO users (email, password, name, role) VALUES ($1, $2, $3, $4) RETURNING id, email, name, role',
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
  res.status(201).json({
    message: 'User registered successfully.',
    token: signAccessToken(user, session.id),
    refreshToken: session.refreshToken,
    expiresIn: config.accessTokenTtl,
    user,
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
    'SELECT id, email, name, role, password FROM users WHERE email = $1',
    [email],
  );
  const row = result.rows[0];

  if (!row) {
    await bcrypt.compare(password, UNKNOWN_USER_HASH);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (!(await bcrypt.compare(password, row.password))) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = toPublicUser(row);
  const session = await createSession(user.id, sessionContext(req));
  res.json({
    token: signAccessToken(user, session.id),
    refreshToken: session.refreshToken,
    expiresIn: config.accessTokenTtl,
    user,
  });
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

  res.json({
    token: signAccessToken(user, rotated.session.id),
    refreshToken: rotated.session.refreshToken,
    expiresIn: config.accessTokenTtl,
    user,
  });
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
