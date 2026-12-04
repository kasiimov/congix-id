// Self-registration always creates a plain account; roles are assigned later
// by the product that needs them, never chosen by the person signing up.
export const REGISTERABLE_ROLES = ['user'] as const;

export type RegisterableRole = (typeof REGISTERABLE_ROLES)[number];

export interface RegisterInput {
  email: string;
  password: string;
  name: string | null;
  role: RegisterableRole;
}

export interface LoginInput {
  email: string;
  password: string;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_NAME_LENGTH = 100;
const MIN_PASSWORD_LENGTH = 8;
// bcrypt only hashes the first 72 bytes of input, so longer passwords are rejected instead of truncated.
const MAX_PASSWORD_BYTES = 72;

function readString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === 'string' ? value : undefined;
}

function asObject(body: unknown): Record<string, unknown> {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

function normalizeEmail(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function invalid(message: string): { ok: false; error: string } {
  return { ok: false, error: message };
}

export function parseRegisterInput(body: unknown): ParseResult<RegisterInput> {
  const input = asObject(body);
  const email = normalizeEmail(readString(input, 'email'));
  const password = readString(input, 'password') ?? '';
  const name = (readString(input, 'name') ?? '').trim();
  const role = (readString(input, 'role') ?? 'user').trim().toLowerCase();

  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return invalid('A valid email address is required.');
  }
  const passwordError = validatePassword(password);
  if (passwordError) {
    return invalid(passwordError);
  }
  if (name.length > MAX_NAME_LENGTH) {
    return invalid(`Name must be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  if (!REGISTERABLE_ROLES.includes(role as RegisterableRole)) {
    return invalid(`Role must be one of: ${REGISTERABLE_ROLES.join(', ')}.`);
  }

  return {
    ok: true,
    value: { email, password, name: name || null, role: role as RegisterableRole },
  };
}

export interface RefreshInput {
  refreshToken: string;
}

export interface EmailInput {
  email: string;
}

export interface TokenInput {
  token: string;
}

export interface PasswordResetInput {
  token: string;
  password: string;
}

function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return `Password must be at most ${MAX_PASSWORD_BYTES} bytes long.`;
  }
  return null;
}

export function parseEmailInput(body: unknown): ParseResult<EmailInput> {
  const email = normalizeEmail(readString(asObject(body), 'email'));

  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return invalid('A valid email address is required.');
  }

  return { ok: true, value: { email } };
}

export function parseTokenInput(body: unknown): ParseResult<TokenInput> {
  const token = (readString(asObject(body), 'token') ?? '').trim();

  if (!token || token.length > 200) {
    return invalid('token is required.');
  }

  return { ok: true, value: { token } };
}

export function parsePasswordResetInput(body: unknown): ParseResult<PasswordResetInput> {
  const input = asObject(body);
  const token = (readString(input, 'token') ?? '').trim();
  const password = readString(input, 'password') ?? '';

  if (!token || token.length > 200) {
    return invalid('token is required.');
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    return invalid(passwordError);
  }

  return { ok: true, value: { token, password } };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRefreshInput(body: unknown): ParseResult<RefreshInput> {
  const refreshToken = (readString(asObject(body), 'refreshToken') ?? '').trim();

  if (!refreshToken) {
    return invalid('refreshToken is required.');
  }

  return { ok: true, value: { refreshToken } };
}

export function parseUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : null;
}

export const ASSIGNABLE_ROLES = ['user', 'student', 'teacher', 'admin'] as const;

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export interface RoleInput {
  role: AssignableRole;
}

export interface PaginationInput {
  limit: number;
  offset: number;
}

export function parseRoleInput(body: unknown): ParseResult<RoleInput> {
  const role = (readString(asObject(body), 'role') ?? '').trim().toLowerCase();

  if (!ASSIGNABLE_ROLES.includes(role as AssignableRole)) {
    return invalid(`Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}.`);
  }

  return { ok: true, value: { role: role as AssignableRole } };
}

export const OAUTH_SCOPES = ['openid', 'profile', 'email'] as const;

export interface OAuthClientInput {
  name: string;
  redirectUris: string[];
  scopes: string[];
  isPublic: boolean;
}

export function parseOAuthClientInput(body: unknown): ParseResult<OAuthClientInput> {
  const input = asObject(body);
  const name = (readString(input, 'name') ?? '').trim();
  if (!name || name.length > 100) {
    return invalid('name is required (at most 100 characters).');
  }

  const rawRedirects = Array.isArray(input.redirectUris) ? input.redirectUris : [];
  if (rawRedirects.length === 0) {
    return invalid('At least one redirect URI is required.');
  }

  const redirectUris: string[] = [];
  for (const value of rawRedirects) {
    if (typeof value !== 'string' || value.length > 2000) {
      return invalid('Each redirect URI must be an absolute URL.');
    }
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return invalid(`Invalid redirect URI: ${value}`);
    }
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
      return invalid('Redirect URIs must use https (http is allowed for localhost).');
    }
    redirectUris.push(value);
  }

  const rawScopes = Array.isArray(input.scopes) ? input.scopes : [...OAUTH_SCOPES];
  const scopes: string[] = [];
  for (const scope of rawScopes) {
    if (typeof scope !== 'string' || !(OAUTH_SCOPES as readonly string[]).includes(scope)) {
      return invalid(`scope must be one of: ${OAUTH_SCOPES.join(', ')}.`);
    }
    if (!scopes.includes(scope)) {
      scopes.push(scope);
    }
  }

  return {
    ok: true,
    value: { name, redirectUris, scopes, isPublic: input.isPublic === true },
  };
}

export function parsePagination(query: unknown): PaginationInput {
  const source = asObject(query);
  const rawLimit = typeof source.limit === 'string' ? Number(source.limit) : Number.NaN;
  const rawOffset = typeof source.offset === 'string' ? Number(source.offset) : Number.NaN;

  return {
    limit: Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50,
    offset: Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0,
  };
}

export interface TwoFactorCodeInput {
  code: string;
}

export interface TwoFactorVerifyInput {
  ticket: string;
  code: string;
}

export interface TwoFactorDisableInput {
  password: string;
  code: string;
}

const MAX_CODE_LENGTH = 32;
const MAX_TICKET_LENGTH = 4096;

function readCode(body: unknown): string {
  return (readString(asObject(body), 'code') ?? '').trim();
}

function invalidCode(code: string): boolean {
  return !code || code.length > MAX_CODE_LENGTH;
}

export function parseTwoFactorCodeInput(body: unknown): ParseResult<TwoFactorCodeInput> {
  const code = readCode(body);
  if (invalidCode(code)) {
    return invalid('code is required.');
  }
  return { ok: true, value: { code } };
}

export function parseTwoFactorVerifyInput(body: unknown): ParseResult<TwoFactorVerifyInput> {
  const input = asObject(body);
  const ticket = (readString(input, 'ticket') ?? '').trim();
  const code = readCode(input);

  if (!ticket || ticket.length > MAX_TICKET_LENGTH) {
    return invalid('ticket is required.');
  }
  if (invalidCode(code)) {
    return invalid('code is required.');
  }
  return { ok: true, value: { ticket, code } };
}

export function parseTwoFactorDisableInput(body: unknown): ParseResult<TwoFactorDisableInput> {
  const input = asObject(body);
  const password = readString(input, 'password') ?? '';
  const code = readCode(input);

  if (!password) {
    return invalid('Password is required.');
  }
  if (invalidCode(code)) {
    return invalid('code is required.');
  }
  return { ok: true, value: { password, code } };
}

export function parseLoginInput(body: unknown): ParseResult<LoginInput> {
  const input = asObject(body);
  const email = normalizeEmail(readString(input, 'email'));
  const password = readString(input, 'password') ?? '';

  if (!email || !password) {
    return invalid('Email and password are required.');
  }

  return { ok: true, value: { email, password } };
}
