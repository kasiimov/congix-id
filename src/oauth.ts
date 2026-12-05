import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import pool from './db';
import { config } from './config';
import { signClientToken, signConsentTicket } from './tokens';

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
  nonce: string | null;
  scopes: string[];
}

export async function issueCode(input: IssueCodeInput): Promise<string> {
  const code = randomBytes(CODE_BYTES).toString('base64url');
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  await pool.query(
    `INSERT INTO oauth_codes ("codeHash", "clientId", "userId", "redirectUri", "codeChallenge", nonce, scopes, "expiresAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      sha256(code),
      input.clientId,
      input.userId,
      input.redirectUri,
      input.codeChallenge,
      input.nonce,
      input.scopes,
      expiresAt,
    ],
  );

  return code;
}

export interface ConsumedCode {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  nonce: string | null;
  scopes: string[];
}

const CONSENT_TICKET_TTL_MS = 5 * 60 * 1000;

export interface ConsentTicketInput {
  userId: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  codeChallenge: string;
  nonce: string | null;
  state: string | null;
}

export interface StoredConsentTicket extends ConsentTicketInput {
  jti: string;
}

export async function createConsentTicket(input: ConsentTicketInput): Promise<string> {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + CONSENT_TICKET_TTL_MS);

  await pool.query(
    `INSERT INTO consent_tickets (jti, "userId", "clientId", "redirectUri", "codeChallenge", nonce, state, scopes, "expiresAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      jti,
      input.userId,
      input.clientId,
      input.redirectUri,
      input.codeChallenge,
      input.nonce,
      input.state,
      input.scopes,
      expiresAt,
    ],
  );

  return signConsentTicket(jti);
}

/** Reads a consent ticket without spending it, so the page can be rendered. */
export async function findConsentTicket(jti: string): Promise<StoredConsentTicket | null> {
  const result = await pool.query<StoredConsentTicket>(
    `SELECT jti, "userId", "clientId", "redirectUri", "codeChallenge", nonce, state, scopes
       FROM consent_tickets
      WHERE jti = $1 AND "usedAt" IS NULL AND "expiresAt" > now()`,
    [jti],
  );
  return result.rows[0] ?? null;
}

/** Single use: the second decision with the same ticket is rejected. */
export async function consumeConsentTicket(jti: string): Promise<StoredConsentTicket | null> {
  const result = await pool.query<StoredConsentTicket>(
    `UPDATE consent_tickets SET "usedAt" = now()
      WHERE jti = $1 AND "usedAt" IS NULL AND "expiresAt" > now()
      RETURNING jti, "userId", "clientId", "redirectUri", "codeChallenge", nonce, state, scopes`,
    [jti],
  );
  return result.rows[0] ?? null;
}

export async function issueClientToken(clientId: string, scopes: string[]): Promise<string> {
  const jti = randomUUID();
  const expiresAt = new Date(Date.now() + config.accessTokenTtlSeconds * 1000);

  await pool.query(
    'INSERT INTO client_tokens (jti, "clientId", scopes, "expiresAt") VALUES ($1, $2, $3, $4)',
    [jti, clientId, scopes, expiresAt],
  );

  return signClientToken(clientId, scopes, jti);
}

export async function isClientTokenActive(jti: string, clientId: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM client_tokens
      WHERE jti = $1 AND "clientId" = $2 AND "revokedAt" IS NULL AND "expiresAt" > now()`,
    [jti, clientId],
  );
  return result.rowCount === 1;
}

/** Revokes every live machine token of a client; returns how many were revoked. */
export async function revokeClientTokens(clientId: string): Promise<number> {
  const result = await pool.query(
    `UPDATE client_tokens SET "revokedAt" = now()
      WHERE "clientId" = $1 AND "revokedAt" IS NULL AND "expiresAt" > now()`,
    [clientId],
  );
  return result.rowCount ?? 0;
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
      RETURNING "userId", "clientId", "redirectUri", "codeChallenge", nonce, scopes`,
    [sha256(code)],
  );
  return result.rows[0] ?? null;
}
