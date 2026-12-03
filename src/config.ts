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

export const config = {
  port,
  databaseUrl,
  jwtSecret: jwtSecret ?? 'congix-id-insecure-development-secret',
  accessTokenTtl: readEnv('ACCESS_TOKEN_TTL') ?? '15m',
  refreshTokenTtlDays,
} as const;
