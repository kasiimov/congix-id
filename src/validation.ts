export const REGISTERABLE_ROLES = ['student', 'teacher'] as const;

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
  const role = (readString(input, 'role') ?? 'student').trim().toLowerCase();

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

export function parseSessionId(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : null;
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
