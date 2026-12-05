import dotenv from 'dotenv';

dotenv.config();

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== '' ? value : undefined;
}

function ttlSeconds(value: string): number {
  const match = /^(\d+)\s*([smhd]?)$/.exec(value.trim());
  if (!match) {
    return 900;
  }
  const amount = Number(match[1]);
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return amount * (multipliers[match[2] || 's'] ?? 1);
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

const dataEncryptionKey = readEnv('DATA_ENCRYPTION_KEY') ?? jwtSecret;
if (isProduction && !readEnv('DATA_ENCRYPTION_KEY')) {
  console.warn('[config] DATA_ENCRYPTION_KEY is not set; TOTP secrets are encrypted with JWT_SECRET.');
}

const port = Number(readEnv('PORT') ?? 4000);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error('PORT must be a valid port number.');
}

const appUrl = (readEnv('APP_URL') ?? `http://localhost:${port}`).replace(/\/+$/, '');
const accessTokenTtl = readEnv('ACCESS_TOKEN_TTL') ?? '15m';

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

const rateLimitStore = readEnv('RATE_LIMIT_STORE') ?? 'postgres';
if (rateLimitStore !== 'memory' && rateLimitStore !== 'postgres') {
  throw new Error("RATE_LIMIT_STORE must be either 'memory' or 'postgres'.");
}

const smtpHost = readEnv('SMTP_HOST');
const smtpPort = Number(readEnv('SMTP_PORT') ?? 587);
const mailFrom = readEnv('MAIL_FROM');

if (smtpHost && (!Number.isInteger(smtpPort) || smtpPort <= 0 || smtpPort > 65535)) {
  throw new Error('SMTP_PORT must be a valid port number.');
}
if (smtpHost && !mailFrom) {
  throw new Error('MAIL_FROM is required when SMTP_HOST is set.');
}
if (isProduction && !smtpHost) {
  throw new Error('SMTP_HOST is required in production, otherwise confirmation and reset emails are not delivered.');
}

const oidcIssuer = (readEnv('OIDC_ISSUER') ?? appUrl).replace(/\/+$/, '');
if (isProduction && !readEnv('OIDC_PRIVATE_KEY')) {
  throw new Error('OIDC_PRIVATE_KEY is required in production so OIDC ID tokens can be signed.');
}
if (isProduction && !oidcIssuer.startsWith('https://')) {
  throw new Error('OIDC_ISSUER must use https in production.');
}

// Browser clients must be listed explicitly; development stays open so a local
// frontend on another port keeps working.
//
// Congix Code runs on its own domain but signs in with these accounts, so its
// origins are always allowed: without them the cross-origin API calls from
// congix-code.uz would be blocked. CORS_ORIGINS adds further origins (Netlify
// draft deploys, a custom domain) without touching code.
const PRODUCT_ORIGINS = [
  'https://congix-code.uz',
  'https://www.congix-code.uz',
  'https://congix-code.netlify.app',
];

const corsOrigins = [
  ...new Set([
    ...PRODUCT_ORIGINS,
    ...(readEnv('CORS_ORIGINS') ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  ]),
];

const metricsToken = readEnv('METRICS_TOKEN') ?? null;

// Social sign-in is opt-in: a provider appears in the UI only when both its
// client id and secret are configured.
const social = {
  google: {
    clientId: readEnv('GOOGLE_CLIENT_ID') ?? null,
    clientSecret: readEnv('GOOGLE_CLIENT_SECRET') ?? null,
  },
  github: {
    clientId: readEnv('GITHUB_CLIENT_ID') ?? null,
    clientSecret: readEnv('GITHUB_CLIENT_SECRET') ?? null,
  },
  gitlab: {
    clientId: readEnv('GITLAB_CLIENT_ID') ?? null,
    clientSecret: readEnv('GITLAB_CLIENT_SECRET') ?? null,
  },
  yandex: {
    clientId: readEnv('YANDEX_CLIENT_ID') ?? null,
    clientSecret: readEnv('YANDEX_CLIENT_SECRET') ?? null,
  },
} as const;

// Express only trusts X-Forwarded-For when this is set; without it the rate
// limiter would see the proxy address as every client's IP.
function parseTrustProxy(value: string | undefined): boolean | number | string | null {
  if (value === undefined) {
    return null;
  }
  if (value === 'true' || value === 'false') {
    return value === 'true';
  }
  const hops = Number(value);
  return Number.isInteger(hops) && hops >= 0 ? hops : value;
}

export const config = {
  port,
  appUrl,
  databaseUrl,
  jwtSecret: jwtSecret ?? 'congix-id-insecure-development-secret',
  dataEncryptionKey: dataEncryptionKey ?? 'congix-id-insecure-development-secret',
  accessTokenTtl,
  accessTokenTtlSeconds: ttlSeconds(accessTokenTtl),
  refreshTokenTtlDays,
  rateLimitWindowMs,
  rateLimitMax,
  loginRateLimitMax,
  rateLimitStore,
  isProduction,
  trustProxy: parseTrustProxy(readEnv('TRUST_PROXY')),
  mailFrom: mailFrom ?? 'Congix ID <no-reply@localhost>',
  smtp: smtpHost
    ? {
        host: smtpHost,
        port: smtpPort,
        user: readEnv('SMTP_USER'),
        pass: readEnv('SMTP_PASS'),
      }
    : null,
  oidc: {
    issuer: oidcIssuer,
    keyId: readEnv('OIDC_KEY_ID') ?? 'congix-id-1',
  },
  cors: {
    origins: corsOrigins,
    allowAll: !isProduction,
  },
  metricsToken,
  social,
} as const;
