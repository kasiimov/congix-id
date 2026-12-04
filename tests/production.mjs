import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const BASE = process.env.PROD_BASE_URL ?? 'http://127.0.0.1:4113';
const METRICS_TOKEN = process.env.PROD_METRICS_TOKEN ?? 'prod-metrics-token';

let pass = 0;
const failures = [];

function check(name, ok, info) {
  if (ok) {
    pass += 1;
    console.log('ok   ' + name);
  } else {
    failures.push(name);
    console.log('FAIL ' + name + (info === undefined ? '' : ' -> ' + JSON.stringify(info)));
  }
}

async function call(method, pathname, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetch(BASE + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});

/** Production config is fail-fast: the process must refuse to start. */
function configCheck(name, env, expectedFragment) {
  const result = spawnSync(process.execPath, ['-e', "require('./dist/config')"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      JWT_SECRET: '',
      SMTP_HOST: '',
      SMTP_PORT: '',
      MAIL_FROM: '',
      OIDC_PRIVATE_KEY: '',
      OIDC_ISSUER: '',
      CORS_ORIGINS: '',
      METRICS_TOKEN: '',
      ...env,
    },
    encoding: 'utf8',
  });
  const output = `${result.stderr}${result.stdout}`;
  check(name, result.status !== 0 && output.includes(expectedFragment), output.trim().slice(-200));
}

configCheck('production refuses missing JWT_SECRET', {}, 'JWT_SECRET is required');
configCheck('production refuses missing SMTP_HOST', { JWT_SECRET: 'prod-secret' }, 'SMTP_HOST is required');
configCheck(
  'production refuses missing OIDC_PRIVATE_KEY',
  { JWT_SECRET: 'prod-secret', SMTP_HOST: '127.0.0.1', MAIL_FROM: 'a@b.c' },
  'OIDC_PRIVATE_KEY is required',
);
configCheck(
  'production refuses http issuer',
  {
    JWT_SECRET: 'prod-secret',
    SMTP_HOST: '127.0.0.1',
    MAIL_FROM: 'a@b.c',
    OIDC_PRIVATE_KEY: privateKey,
    OIDC_ISSUER: 'http://id.example.com',
  },
  'must use https',
);

const health = await call('GET', '/health');
check('prod health 200', health.status === 200 && health.data?.status === 'ok', health.data);
check(
  'prod sends HSTS',
  (health.headers.get('strict-transport-security') ?? '').includes('max-age=31536000'),
  health.headers.get('strict-transport-security'),
);

const preflight = await fetch(BASE + '/api/auth/login', {
  method: 'OPTIONS',
  headers: { origin: 'https://app.example', 'access-control-request-method': 'POST' },
});
check(
  'prod sends no CORS for an unlisted origin',
  !preflight.headers.get('access-control-allow-origin'),
  preflight.headers.get('access-control-allow-origin'),
);

const lockedMetrics = await fetch(BASE + '/metrics');
check('prod metrics needs a token', lockedMetrics.status === 401, lockedMetrics.status);
const openMetrics = await fetch(BASE + '/metrics', {
  headers: { authorization: `Bearer ${METRICS_TOKEN}` },
});
const metricsText = await openMetrics.text();
check('prod metrics with token', openMetrics.status === 200 && metricsText.includes('congix_up 1'));

const discovery = await call('GET', '/.well-known/openid-configuration');
check('prod discovery uses https issuer', discovery.data?.issuer === 'https://id.example.com', discovery.data?.issuer);

const email = `prod-${Date.now()}@example.com`;
const registered = await call('POST', '/api/auth/register', {
  body: { email, password: 'supersecret1' },
});
check('prod register 201', registered.status === 201, registered.data);

const refreshed = await call('POST', '/api/auth/refresh', {
  body: { refreshToken: registered.data?.refreshToken },
});
check(
  'prod refresh 200',
  refreshed.status === 200 && typeof refreshed.data?.token === 'string',
  refreshed.data,
);

const me = await call('GET', '/api/auth/me', { token: refreshed.data?.token });
check('prod me 200', me.status === 200 && me.data?.user?.email === email, me.data);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log('failed: ' + failures.join(' | '));
  process.exitCode = 1;
}
