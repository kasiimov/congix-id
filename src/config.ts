import dotenv from 'dotenv';

dotenv.config();

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== '' ? value : undefined;
}

const isProduction = process.env.NODE_ENV === 'production';
const databaseUrl = readEnv('DATABASE_URL');
const jwtSecret = readEnv('JWT_SECRET');

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required. Copy .env.example to .env and fill it in.');
}

if (!jwtSecret) {
  if (isProduction) {
    throw new Error('JWT_SECRET is required in production.');
  }
  console.warn('[config] JWT_SECRET is not set; using an insecure development-only secret.');
}

const port = Number(readEnv('PORT') ?? 4000);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error('PORT must be a valid port number.');
}

const refreshTokenTtlDays = Number(readEnv('REFRESH_TOKEN_TTL_DAYS') ?? 30);
if (!Number.isInteger(refreshTokenTtlDays) || refreshTokenTtlDays <= 0) {
  throw new Error('REFRESH_TOKEN_TTL_DAYS must be a positive number of days.');
}

const rateLimitWindowMs = Number(readEnv('RATE_LIMIT_WINDOW_MS') ?? 15 * 60 * 1000);
if (!Number.isInteger(rateLimitWindowMs) || rateLimitWindowMs < 1000) {
  throw new Error('RATE_LIMIT_WINDOW_MS must be at least 1000 milliseconds.');
}

const rateLimitMax = Number(readEnv('RATE_LIMIT_MAX') ?? 30);
if (!Number.isInteger(rateLimitMax) || rateLimitMax <= 0) {
  throw new Error('RATE_LIMIT_MAX must be a positive number.');
}

const loginRateLimitMax = Number(readEnv('LOGIN_RATE_LIMIT_MAX') ?? 10);
if (!Number.isInteger(loginRateLimitMax) || loginRateLimitMax <= 0) {
  throw new Error('LOGIN_RATE_LIMIT_MAX must be a positive number.');
}

export const config = {
  port,
  appUrl: (readEnv('APP_URL') ?? `http://localhost:${port}`).replace(/\/+$/, ''),
  databaseUrl,
  jwtSecret: jwtSecret ?? 'congix-id-insecure-development-secret',
  accessTokenTtl: readEnv('ACCESS_TOKEN_TTL') ?? '15m',
  refreshTokenTtlDays,
  rateLimitWindowMs,
  rateLimitMax,
  loginRateLimitMax,
} as const;
