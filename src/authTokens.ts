import { createHash, randomBytes } from 'node:crypto';
import pool from './db';

export type TokenPurpose = 'verify_email' | 'reset_password';

const TOKEN_BYTES = 32;
const RESEND_COOLDOWN_MS = 60_000;

export const TOKEN_TTL_MS: Record<TokenPurpose, number> = {
  verify_email: 24 * 60 * 60 * 1000,
  reset_password: 30 * 60 * 1000,
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Issues a single-use token. Returns null when one was issued for the same user
 * and purpose within the cooldown, so repeated requests cannot spam a mailbox.
 */
export async function issueAuthToken(userId: string, purpose: TokenPurpose): Promise<string | null> {
  const cutoff = new Date(Date.now() - RESEND_COOLDOWN_MS);
  const recent = await pool.query(
    `SELECT 1 FROM auth_tokens
      WHERE "userId" = $1 AND purpose = $2 AND "usedAt" IS NULL AND "createdAt" > $3
      LIMIT 1`,
    [userId, purpose, cutoff],
  );
  if (recent.rowCount === 1) {
    return null;
  }

  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS[purpose]);
  await pool.query(
    'INSERT INTO auth_tokens ("userId", purpose, "tokenHash", "expiresAt") VALUES ($1, $2, $3, $4)',
    [userId, purpose, hashToken(token), expiresAt],
  );
  return token;
}

/** Marks the token used and returns its user, or null when it is not usable. */
export async function consumeAuthToken(token: string, purpose: TokenPurpose): Promise<string | null> {
  const result = await pool.query<{ userId: string }>(
    `UPDATE auth_tokens SET "usedAt" = now()
      WHERE "tokenHash" = $1 AND purpose = $2 AND "usedAt" IS NULL AND "expiresAt" > now()
      RETURNING "userId"`,
    [hashToken(token), purpose],
  );
  return result.rows[0]?.userId ?? null;
}

/** Revokes every outstanding token of that purpose, e.g. after a password change. */
export async function invalidateAuthTokens(userId: string, purpose: TokenPurpose): Promise<void> {
  await pool.query(
    'UPDATE auth_tokens SET "usedAt" = now() WHERE "userId" = $1 AND purpose = $2 AND "usedAt" IS NULL',
    [userId, purpose],
  );
}
