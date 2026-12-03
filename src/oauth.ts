import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import pool from './db';

const CODE_BYTES = 32;
const CODE_TTL_MS = 5 * 60 * 1000;

export interface OAuthClient {
  clientId: string;
  name: string;
  secretHash: string | null;
  redirectUris: string[];
  scopes: string[];
}

export interface CreateClientInput {
  name: string;
  redirectUris: string[];
  scopes: string[];
  isPublic: boolean;
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Constant-time comparison of a presented secret with a stored hash. */
export function matchesHash(secret: string, expectedHash: string): boolean {
  const actual = Buffer.from(sha256(secret), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** PKCE S256: BASE64URL(SHA256(verifier)) must equal the stored challenge. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  return createHash('sha256').update(verifier).digest('base64url') === challenge;
}

export async function findClient(clientId: string): Promise<OAuthClient | undefined> {
  const result = await pool.query<OAuthClient>(
    `SELECT "clientId", name, "secretHash", "redirectUris", scopes
       FROM oauth_clients WHERE "clientId" = $1`,
    [clientId],
  );
  return result.rows[0];
}

export async function createOAuthClient(
  input: CreateClientInput,
): Promise<{ clientId: string; clientSecret: string | null }> {
  const clientId = `congix_${randomBytes(12).toString('hex')}`;
  const clientSecret = input.isPublic ? null : randomBytes(32).toString('base64url');

  await pool.query(
    `INSERT INTO oauth_clients ("clientId", name, "secretHash", "redirectUris", scopes)
     VALUES ($1, $2, $3, $4, $5)`,
    [clientId, input.name, clientSecret ? sha256(clientSecret) : null, input.redirectUris, input.scopes],
  );

  return { clientId, clientSecret };
}

export interface IssueCodeInput {
  clientId: string;
  userId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: string[];
}

export async function issueCode(input: IssueCodeInput): Promise<string> {
  const code = randomBytes(CODE_BYTES).toString('base64url');
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  await pool.query(
    `INSERT INTO oauth_codes ("codeHash", "clientId", "userId", "redirectUri", "codeChallenge", scopes, "expiresAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [sha256(code), input.clientId, input.userId, input.redirectUri, input.codeChallenge, input.scopes, expiresAt],
  );

  return code;
}

export interface ConsumedCode {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: string[];
}

/** Scopes the user already consented to for this client, if any. */
export async function findGrant(userId: string, clientId: string): Promise<string[] | null> {
  const result = await pool.query<{ scopes: string[] }>(
    'SELECT scopes FROM oauth_grants WHERE "userId" = $1 AND "clientId" = $2',
    [userId, clientId],
  );
  return result.rows[0]?.scopes ?? null;
}

/** Records consent, keeping scopes granted earlier as well. */
export async function saveGrant(userId: string, clientId: string, scopes: string[]): Promise<void> {
  await pool.query(
    `INSERT INTO oauth_grants ("userId", "clientId", scopes) VALUES ($1, $2, $3)
     ON CONFLICT ("userId", "clientId") DO UPDATE SET scopes = (
       SELECT ARRAY(SELECT DISTINCT unnest(oauth_grants.scopes || EXCLUDED.scopes))
     )`,
    [userId, clientId, scopes],
  );
}

/** Atomically marks the code used, so a replayed code can never be exchanged. */
export async function consumeCode(code: string): Promise<ConsumedCode | null> {
  const result = await pool.query<ConsumedCode>(
    `UPDATE oauth_codes SET "usedAt" = now()
      WHERE "codeHash" = $1 AND "usedAt" IS NULL AND "expiresAt" > now()
      RETURNING "userId", "clientId", "redirectUri", "codeChallenge", scopes`,
    [sha256(code)],
  );
  return result.rows[0] ?? null;
}
