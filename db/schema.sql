-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is required.
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password text NOT NULL,
  name text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'student', 'teacher', 'admin')),
  "emailVerifiedAt" timestamptz,
  "totpSecret" text,
  "totpEnabledAt" timestamptz,
  "blockedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

-- Older databases created users before email verification and 2FA existed.
ALTER TABLE users ADD COLUMN IF NOT EXISTS "emailVerifiedAt" timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "totpSecret" text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "totpEnabledAt" timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS "blockedAt" timestamptz;

-- Self-registration creates plain accounts. `student` and `teacher` stay valid
-- values for products that assign them later, so existing rows keep working.
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'user';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('user', 'student', 'teacher', 'admin'));

CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);

-- One-time code handed to the SPA after a social sign-in redirect, so access
-- and refresh tokens never appear in a URL or browser history.
-- Congix Code (congix-code.uz) signs in with these accounts and keeps the
-- student's learning data here: one JSON snapshot per user plus a revision
-- that stops two devices from overwriting each other.
CREATE TABLE IF NOT EXISTS code_state (
  "userId" uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision bigint NOT NULL DEFAULT 1,
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

-- Plan for Congix Code: { pro, proUntil, courses, aiUntil }. Written by the
-- admin or by a payment, read by the site and its edge functions.
ALTER TABLE users ADD COLUMN IF NOT EXISTS "codePlan" jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS social_login_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "codeHash" text NOT NULL UNIQUE,
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS social_login_codes_expiry_idx ON social_login_codes ("expiresAt");

-- Refresh-token sessions. Only a SHA-256 hash of the token is stored, so a
-- database leak cannot be replayed against the API.
CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "refreshTokenHash" text NOT NULL UNIQUE,
  "userAgent" text,
  ip text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "lastUsedAt" timestamptz NOT NULL DEFAULT now(),
  "expiresAt" timestamptz NOT NULL,
  "revokedAt" timestamptz,
  -- Set when the session was created by an OAuth client, so its refresh token
  -- cannot be redeemed by another client.
  "oauthClientId" text
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS "oauthClientId" text;

CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions ("userId");

-- Single-use tokens for email confirmation and password reset. Stored hashed
-- and marked used instead of deleted, so a replay is always rejected.
CREATE TABLE IF NOT EXISTS auth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  "tokenHash" text NOT NULL UNIQUE,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS auth_tokens_user_purpose_idx ON auth_tokens ("userId", purpose);

-- Recovery codes for 2FA. Same idea as refresh tokens: only a hash is stored,
-- and a code is marked used rather than deleted.
CREATE TABLE IF NOT EXISTS recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "codeHash" text NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recovery_codes_user_idx ON recovery_codes ("userId");

-- Security-relevant events: sign-ins, role changes, blocking, 2FA and password
-- resets. The actor may be deleted later, so the reference is nullable.
CREATE TABLE IF NOT EXISTS audit_log (
  id bigserial PRIMARY KEY,
  "actorId" uuid REFERENCES users (id) ON DELETE SET NULL,
  action text NOT NULL,
  "targetId" uuid,
  ip text,
  "userAgent" text,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_log_created_at_idx ON audit_log ("createdAt" DESC);

-- Tickets for the second login step. A ticket is single-use and short-lived,
-- so a leaked ticket plus an observed code cannot open a second session.
CREATE TABLE IF NOT EXISTS login_tickets (
  jti uuid PRIMARY KEY,
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS login_tickets_user_idx ON login_tickets ("userId");

-- Fixed-window rate limit counters, shared by every API instance.
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  key text PRIMARY KEY,
  "windowStart" timestamptz NOT NULL,
  count integer NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limit_buckets_window_idx ON rate_limit_buckets ("windowStart");

-- OAuth 2.0 clients. Public clients have no secret and must use PKCE.
CREATE TABLE IF NOT EXISTS oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "clientId" text NOT NULL UNIQUE,
  name text NOT NULL,
  "secretHash" text,
  "redirectUris" text[] NOT NULL,
  scopes text[] NOT NULL DEFAULT ARRAY['openid', 'profile', 'email'],
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

-- Authorization codes are single-use, short-lived and stored hashed.
CREATE TABLE IF NOT EXISTS oauth_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "codeHash" text NOT NULL UNIQUE,
  "clientId" text NOT NULL REFERENCES oauth_clients ("clientId") ON DELETE CASCADE,
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "redirectUri" text NOT NULL,
  "codeChallenge" text NOT NULL,
  nonce text,
  scopes text[] NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE oauth_codes ADD COLUMN IF NOT EXISTS nonce text;

CREATE INDEX IF NOT EXISTS oauth_codes_client_idx ON oauth_codes ("clientId");

-- Machine tokens issued through client_credentials. Stored so an admin can
-- revoke them before they expire; a token without a live row is rejected.
CREATE TABLE IF NOT EXISTS client_tokens (
  jti uuid PRIMARY KEY,
  "clientId" text NOT NULL REFERENCES oauth_clients ("clientId") ON DELETE CASCADE,
  scopes text[] NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "revokedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS client_tokens_client_idx ON client_tokens ("clientId");

-- Short-lived consent tickets: the consent page is opened without a cookie
-- session, so the ticket in the URL is the capability to approve once.
CREATE TABLE IF NOT EXISTS consent_tickets (
  jti uuid PRIMARY KEY,
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "clientId" text NOT NULL REFERENCES oauth_clients ("clientId") ON DELETE CASCADE,
  "redirectUri" text NOT NULL,
  "codeChallenge" text NOT NULL,
  nonce text,
  state text,
  scopes text[] NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE consent_tickets ADD COLUMN IF NOT EXISTS nonce text;

-- Consent a user gave to a client: once granted, the same scopes skip the
-- consent response on later authorizations.
CREATE TABLE IF NOT EXISTS oauth_grants (
  "userId" uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  "clientId" text NOT NULL REFERENCES oauth_clients ("clientId") ON DELETE CASCADE,
  scopes text[] NOT NULL DEFAULT '{}',
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("userId", "clientId")
);
