import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';

const execFileAsync = promisify(execFile);
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4111';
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

async function call(method, path, { body, headers: extra } = {}) {
  const headers = { 'content-type': 'application/json', ...(extra ?? {}) };
  const res = await fetch(BASE + path, {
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

const health = await call('GET', '/health');
check('health 200', health.status === 200 && health.data?.status === 'ok', health.data);
check('nosniff header', health.headers.get('x-content-type-options') === 'nosniff');
check('referrer policy', health.headers.get('referrer-policy') === 'no-referrer');
check('frame options', health.headers.get('x-frame-options') === 'DENY');
check('request id present', /^[A-Za-z0-9._-]{1,64}$/.test(health.headers.get('x-request-id') ?? ''), health.headers.get('x-request-id'));
check('x-powered-by hidden', !health.headers.has('x-powered-by'));

const echoed = await call('GET', '/health', { headers: { 'x-request-id': 'test-request-123' } });
check('incoming request id echoed', echoed.headers.get('x-request-id') === 'test-request-123');
const rejected = await call('GET', '/health', { headers: { 'x-request-id': 'bad id with spaces' } });
check('bad request id replaced', rejected.headers.get('x-request-id') !== 'bad id with spaces');

const unauthorized = await call('GET', '/api/auth/me');
check('me 401', unauthorized.status === 401);
check('no-store on api', unauthorized.headers.get('cache-control') === 'no-store', unauthorized.headers.get('cache-control'));
check('pragma no-cache', unauthorized.headers.get('pragma') === 'no-cache');

const root = await call('GET', '/');
check('root message', root.status === 200 && root.data?.message === 'Congix ID API is running', root.data);
check('unknown route 404', (await call('GET', '/definitely-not-here')).status === 404);

const metrics = await fetch(BASE + '/metrics');
const metricsText = await metrics.text();
check('metrics 200', metrics.status === 200);
check('metrics content type', (metrics.headers.get('content-type') ?? '').startsWith('text/plain'));
check('metrics counter rendered', metricsText.includes('congix_http_requests_total{'), metricsText.slice(0, 80));
check('metrics up gauge', metricsText.includes('congix_up 1'));
check('metrics records health route', /congix_http_requests_total\{method="GET",route="\/health",status="200"\}/.test(metricsText), metricsText.slice(0, 200));

const preflight = await fetch(BASE + '/api/auth/login', {
  method: 'OPTIONS',
  headers: {
    origin: 'https://app.example',
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'content-type',
  },
});
check(
  'cors open in development',
  preflight.status === 204 && preflight.headers.get('access-control-allow-origin') === '*',
  [preflight.status, preflight.headers.get('access-control-allow-origin')],
);

const email = `ops-${Date.now()}@example.com`;
const registered = await call('POST', '/api/auth/register', { body: { email, password: 'supersecret1' } });
check('register for cleanup test', registered.status === 201, registered.data);
const userId = registered.data?.user?.id;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const expiredId = randomUUID();
await client.query(
  `INSERT INTO sessions (id, "userId", "refreshTokenHash", "expiresAt")
   VALUES ($1, $2, $3, now() - interval '30 days')`,
  [expiredId, userId, `expired-${randomUUID()}`],
);
const before = await client.query('SELECT 1 FROM sessions WHERE id = $1', [expiredId]);
check('expired session inserted', before.rowCount === 1);

await execFileAsync(process.execPath, [
  '-e',
  "require('./dist/maintenance').cleanupExpired().then(() => process.exit(0))",
]);

const after = await client.query('SELECT 1 FROM sessions WHERE id = $1', [expiredId]);
check('cleanup removed expired session', after.rowCount === 0);
await client.end();

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log('failed: ' + failures.join(' | '));
  process.exitCode = 1;
}
