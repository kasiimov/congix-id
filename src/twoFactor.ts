import { randomInt, randomUUID } from 'node:crypto';
import pool from './db';
import { signTwoFactorTicket } from './tokens';
import { decryptSecret, encryptSecret, hashRecoveryCode } from './crypto';
import { generateTotpSecret } from './totp';

const RECOVERY_CODE_COUNT = 10;
// No 0/o/1/l/i: recovery codes get copied by hand.
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export interface TwoFactorState {
  secret: string | null;
  enabled: boolean;
}

export async function getTwoFactorState(userId: string): Promise<TwoFactorState> {
  const result = await pool.query<{ totpSecret: string | null; enabled: boolean }>(
    'SELECT "totpSecret", ("totpEnabledAt" IS NOT NULL) AS enabled FROM users WHERE id = $1',
    [userId],
  );
  const row = result.rows[0];

  return {
    secret: row?.totpSecret ? decryptSecret(row.totpSecret) : null,
    enabled: row?.enabled ?? false,
  };
}

/** Stores a pending secret; 2FA only starts working after a code is confirmed. */
export async function startTotpSetup(userId: string): Promise<string> {
  const secret = generateTotpSecret();
  await pool.query('UPDATE users SET "totpSecret" = $1, "totpEnabledAt" = NULL WHERE id = $2', [
    encryptSecret(secret),
    userId,
  ]);
  return secret;
}

export async function enableTotp(userId: string): Promise<string[]> {
  const codes = await createRecoveryCodes(userId);
  await pool.query(
    'UPDATE users SET "totpEnabledAt" = now(), "updatedAt" = now() WHERE id = $1 AND "totpSecret" IS NOT NULL',
    [userId],
  );
  return codes;
}

export async function disableTotp(userId: string): Promise<void> {
  await pool.query(
    'UPDATE users SET "totpSecret" = NULL, "totpEnabledAt" = NULL, "updatedAt" = now() WHERE id = $1',
    [userId],
  );
  await pool.query('DELETE FROM recovery_codes WHERE "userId" = $1', [userId]);
}

function newRecoveryCode(): string {
  let code = '';
  for (let index = 0; index < 8; index += 1) {
    code += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

async function createRecoveryCodes(userId: string): Promise<string[]> {
  await pool.query('DELETE FROM recovery_codes WHERE "userId" = $1', [userId]);

  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
  for (const code of codes) {
    await pool.query('INSERT INTO recovery_codes ("userId", "codeHash") VALUES ($1, $2)', [
      userId,
      hashRecoveryCode(code),
    ]);
  }
  return codes;
}

const LOGIN_TICKET_TTL_MS = 5 * 60 * 1000;

/** Issues the short-lived ticket that proves the password step. */
export async function createLoginTicket(userId: string): Promise<string> {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + LOGIN_TICKET_TTL_MS);
  await pool.query('INSERT INTO login_tickets (jti, "userId", "expiresAt") VALUES ($1, $2, $3)', [
    jti,
    userId,
    expiresAt,
  ]);
  return signTwoFactorTicket(userId, jti);
}

/** Single use: a second login with the same ticket is rejected. */
export async function consumeLoginTicket(jti: string, userId: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE login_tickets SET "usedAt" = now()
      WHERE jti = $1 AND "userId" = $2 AND "usedAt" IS NULL AND "expiresAt" > now()
      RETURNING jti`,
    [jti, userId],
  );
  return result.rowCount === 1;
}

/** A recovery code works once, even inside the same login attempt. */
export async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE recovery_codes SET "usedAt" = now()
      WHERE "userId" = $1 AND "codeHash" = $2 AND "usedAt" IS NULL
      RETURNING id`,
    [userId, hashRecoveryCode(code)],
  );
  return result.rowCount === 1;
}
