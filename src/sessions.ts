import { createHash, randomBytes } from 'node:crypto';
import pool from './db';
import { config } from './config';

const REFRESH_TOKEN_BYTES = 32;
const USER_AGENT_MAX_LENGTH = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SessionContext {
  userAgent?: string | null;
  ip?: string | null;
}

export interface CreatedSession {
  id: string;
  refreshToken: string;
  expiresAt: Date;
}

export interface SessionSummary {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

function refreshExpiry(): Date {
  return new Date(Date.now() + config.refreshTokenTtlDays * DAY_MS);
}

function normalizeUserAgent(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, USER_AGENT_MAX_LENGTH) : null;
}

function insertSession(
  client: { query: typeof pool.query },
  userId: string,
  context: SessionContext,
  oauthClientId: string | null = null,
) {
  const refreshToken = newRefreshToken();
  const expiresAt = refreshExpiry();
  const query = client.query<{ id: string }>(
    `INSERT INTO sessions ("userId", "refreshTokenHash", "userAgent", ip, "expiresAt", "oauthClientId")
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      userId,
      hashToken(refreshToken),
      normalizeUserAgent(context.userAgent),
      context.ip ?? null,
      expiresAt,
      oauthClientId,
    ],
  );
  return query.then((result) => ({ id: result.rows[0].id, refreshToken, expiresAt }));
}

export async function createSession(
  userId: string,
  context: SessionContext = {},
  oauthClientId: string | null = null,
): Promise<CreatedSession> {
  return insertSession(pool, userId, context, oauthClientId);
}

/** Lets the token endpoint reject a refresh token used with the wrong client. */
export async function findRefreshSession(
  refreshToken: string,
): Promise<{ userId: string; oauthClientId: string | null } | null> {
  const result = await pool.query<{ userId: string; oauthClientId: string | null }>(
    `SELECT "userId", "oauthClientId" FROM sessions
      WHERE "refreshTokenHash" = $1 AND "revokedAt" IS NULL AND "expiresAt" > now()`,
    [hashToken(refreshToken)],
  );
  return result.rows[0] ?? null;
}

/**
 * Exchanges a refresh token for a new one. The old token is revoked in the same
 * transaction, so a replayed old token can no longer be used.
 */
export async function rotateSession(
  refreshToken: string,
  context: SessionContext = {},
): Promise<{ userId: string; session: CreatedSession } | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query<{ id: string; userId: string; oauthClientId: string | null }>(
      `SELECT id, "userId", "oauthClientId" FROM sessions
        WHERE "refreshTokenHash" = $1 AND "revokedAt" IS NULL AND "expiresAt" > now()
        FOR UPDATE`,
      [hashToken(refreshToken)],
    );
    const row = current.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return null;
    }

    await client.query(
      'UPDATE sessions SET "revokedAt" = now(), "lastUsedAt" = now() WHERE id = $1',
      [row.id],
    );
    // Rotation keeps the OAuth client binding, so a session cannot change owner.
    const session = await insertSession(client, row.userId, context, row.oauthClientId);
    await client.query('COMMIT');
    return { userId: row.userId, session };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export interface ActiveSession {
  role: string;
  email: string;
}

/**
 * The session must be alive and the caller gets the *current* role and email,
 * so a role change or an account edit applies without waiting for token expiry.
 */
export async function getActiveSession(
  sessionId: string,
  userId: string,
): Promise<ActiveSession | null> {
  const result = await pool.query<ActiveSession>(
    `SELECT u.role, u.email FROM sessions s
       JOIN users u ON u.id = s."userId"
      WHERE s.id = $1 AND s."userId" = $2 AND s."revokedAt" IS NULL AND s."expiresAt" > now()`,
    [sessionId, userId],
  );
  return result.rows[0] ?? null;
}

export async function revokeSessionByToken(refreshToken: string): Promise<boolean> {
  const result = await pool.query(
    'UPDATE sessions SET "revokedAt" = now() WHERE "refreshTokenHash" = $1 AND "revokedAt" IS NULL',
    [hashToken(refreshToken)],
  );
  return result.rowCount === 1;
}

export async function revokeUserSession(userId: string, sessionId: string): Promise<boolean> {
  const result = await pool.query(
    'UPDATE sessions SET "revokedAt" = now() WHERE id = $1 AND "userId" = $2 AND "revokedAt" IS NULL',
    [sessionId, userId],
  );
  return result.rowCount === 1;
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await pool.query('UPDATE sessions SET "revokedAt" = now() WHERE "userId" = $1 AND "revokedAt" IS NULL', [
    userId,
  ]);
}

export async function listSessions(userId: string): Promise<SessionSummary[]> {
  const result = await pool.query<SessionSummary>(
    `SELECT id, "userAgent", ip, "createdAt", "lastUsedAt", "expiresAt"
       FROM sessions
      WHERE "userId" = $1 AND "revokedAt" IS NULL AND "expiresAt" > now()
      ORDER BY "lastUsedAt" DESC`,
    [userId],
  );
  return result.rows;
}
