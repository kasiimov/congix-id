import { spawn } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { openSync, existsSync, mkdtempSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';

const ROOT = path.resolve(import.meta.dirname, '..');
const API_PORT = Number(process.env.E2E_API_PORT ?? 4111);
const RATE_PORT = Number(process.env.E2E_RATE_PORT ?? 4112);
const SMTP_PORT = Number(process.env.E2E_SMTP_PORT ?? 2525);
const PROD_PORT = Number(process.env.E2E_PROD_PORT ?? 4113);
const PROD_METRICS_TOKEN = 'prod-metrics-token';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required; point it at a disposable database.');
  process.exit(1);
}
if (!existsSync(path.join(ROOT, 'dist', 'index.js'))) {
  console.error('dist/index.js is missing; run "npm run build" first.');
  process.exit(1);
}

const workdir = mkdtempSync(path.join(tmpdir(), 'congix-e2e-'));
const mailLog = path.join(workdir, 'mail.log');
const apiLog = path.join(workdir, 'api.log');
const rateLog = path.join(workdir, 'rate.log');
const smtpLog = path.join(workdir, 'smtp.log');
const prodLog = path.join(workdir, 'prod.log');

const children = [];

function start(file, env, logFile) {
  const fd = openSync(logFile, 'a');
  const child = spawn(process.execPath, [path.join(ROOT, file)], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', fd, fd],
  });
  children.push(child);
  return child;
}

async function waitForHttp(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status < 500 || response.status === 503) {
        return;
      }
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function waitForPort(port, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const attempt = () => {
      const socket = createConnection({ port, host: '127.0.0.1' });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for port ${port}`));
        } else {
          setTimeout(attempt, 250);
        }
      });
    };
    attempt();
  });
}

function runSuite(file, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'tests', file)], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    });
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

const sharedEnv = {
  BASE_URL: `http://127.0.0.1:${API_PORT}`,
  RATE_LIMIT_BASE_URL: `http://127.0.0.1:${RATE_PORT}`,
  MAIL_LOG: mailLog,
  API_LOG: apiLog,
};

const apiEnv = {
  PORT: String(API_PORT),
  APP_URL: `http://127.0.0.1:${API_PORT}`,
  JWT_SECRET: process.env.JWT_SECRET ?? 'e2e-secret',
  DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY ?? 'e2e-encryption-key',
  RATE_LIMIT_MAX: '600',
  LOGIN_RATE_LIMIT_MAX: '300',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(SMTP_PORT),
  MAIL_FROM: 'Congix ID <no-reply@example.com>',
  NODE_ENV: 'test',
};

// Production mode rejects every insecure default, so the suite runs a real
// production-configured instance next to the development ones.
const oidcKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});

const suites = [
  ['sessions.mjs', 'sessions and refresh tokens'],
  ['rate-limits.mjs', 'rate limiting'],
  ['email.mjs', 'email verification and password reset'],
  ['two-factor.mjs', 'two-factor authentication'],
  ['admin.mjs', 'roles, admin API and audit'],
  ['oauth.mjs', 'OAuth 2.0 / OIDC'],
  ['ops.mjs', 'headers, metrics, cleanup'],
  [
    'production.mjs',
    'production config and mode',
    { PROD_BASE_URL: `http://127.0.0.1:${PROD_PORT}`, PROD_METRICS_TOKEN },
  ],
];

let failed = 0;

try {
  // Counters live in the database now; a reused database must start clean.
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query('DELETE FROM rate_limit_buckets');
  await admin.end();

  start('tests/fake-smtp.mjs', { MAIL_LOG: mailLog, SMTP_PORT: String(SMTP_PORT) }, smtpLog);
  await waitForPort(SMTP_PORT);
  console.log(`fake SMTP listening on ${SMTP_PORT}`);

  start('dist/index.js', apiEnv, apiLog);
  await waitForHttp(`${sharedEnv.BASE_URL}/health`);
  console.log(`API listening on ${API_PORT}`);

  start('dist/index.js', { ...apiEnv, PORT: String(RATE_PORT), RATE_LIMIT_MAX: '60', LOGIN_RATE_LIMIT_MAX: '3', RATE_LIMIT_WINDOW_MS: '600000' }, rateLog);
  await waitForHttp(`${sharedEnv.RATE_LIMIT_BASE_URL}/health`);
  console.log(`rate-limit API listening on ${RATE_PORT}`);

  start('dist/index.js', {
    ...apiEnv,
    NODE_ENV: 'production',
    PORT: String(PROD_PORT),
    APP_URL: 'https://id.example.com',
    OIDC_ISSUER: 'https://id.example.com',
    OIDC_PRIVATE_KEY: oidcKey,
    CORS_ORIGINS: '',
    METRICS_TOKEN: PROD_METRICS_TOKEN,
  }, prodLog);
  await waitForHttp(`http://127.0.0.1:${PROD_PORT}/health`);
  console.log(`production API listening on ${PROD_PORT}`);

  for (const [file, title, extraEnv] of suites) {
    console.log(`\n=== ${title} (tests/${file}) ===`);
    const code = await runSuite(file, { ...sharedEnv, ...(extraEnv ?? {}) });
    if (code !== 0) {
      failed += 1;
      console.error(`suite failed: tests/${file} (exit ${code})`);
    }
  }
} catch (error) {
  failed += 1;
  console.error('E2E setup failed:', error instanceof Error ? error.message : error);
  console.error(`logs: ${workdir}`);
} finally {
  for (const child of children) {
    child.kill('SIGTERM');
  }
}

console.log(`\n${suites.length - failed}/${suites.length} suites passed`);
if (failed > 0) {
  console.error(`logs kept in ${workdir}`);
  process.exitCode = 1;
}
