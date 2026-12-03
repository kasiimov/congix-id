const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4111';
let pass = 0; const failures = [];
function check(name, ok, info) { if (ok) { pass += 1; console.log('ok   ' + name); } else { failures.push(name); console.log('FAIL ' + name + (info === undefined ? '' : ' -> ' + JSON.stringify(info))); } }
async function call(method, path, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
const email = `e2e-${Date.now()}@example.com`;
const password = 'supersecret1';

const health = await call('GET', '/health');
check('health 200', health.status === 200 && health.data?.status === 'ok', health.data);

const reg = await call('POST', '/api/auth/register', { body: { email, password, name: 'E2E', role: 'student' } });
check('register 201', reg.status === 201, reg.data);
check('register returns access token', typeof reg.data?.token === 'string' && reg.data.token.split('.').length === 3);
check('register returns refresh token', typeof reg.data?.refreshToken === 'string' && reg.data.refreshToken.length >= 40);
check('register expiresIn=15m', reg.data?.expiresIn === '15m');
check('register hides password', reg.data?.user && !('password' in reg.data.user));

const me1 = await call('GET', '/api/auth/me', { token: reg.data.token });
check('me 200', me1.status === 200 && me1.data?.user?.email === email, me1.data);

check('duplicate email 409', (await call('POST', '/api/auth/register', { body: { email: email.toUpperCase(), password } })).status === 409);
check('short password 400', (await call('POST', '/api/auth/register', { body: { email: `s-${Date.now()}@example.com`, password: 'short' } })).status === 400);
check('admin role 400', (await call('POST', '/api/auth/register', { body: { email: `a-${Date.now()}@example.com`, password, role: 'admin' } })).status === 400);
check('wrong password 401', (await call('POST', '/api/auth/login', { body: { email, password: 'wrongpass1' } })).status === 401);
check('unknown email 401', (await call('POST', '/api/auth/login', { body: { email: `nobody-${Date.now()}@example.com`, password } })).status === 401);

const login = await call('POST', '/api/auth/login', { body: { email: email.toUpperCase(), password } });
check('login uppercase email 200', login.status === 200 && login.data?.user?.email === email, login.data);

const sessions = await call('GET', '/api/auth/sessions', { token: login.data.token });
check('sessions list 2', sessions.status === 200 && sessions.data?.sessions?.length === 2, sessions.data);
check('exactly one current session', sessions.data?.sessions?.filter((s) => s.current).length === 1);
check('sessions hide token hash', (sessions.data?.sessions ?? []).every((s) => !('refreshTokenHash' in s)));

const rot = await call('POST', '/api/auth/refresh', { body: { refreshToken: reg.data.refreshToken } });
check('refresh 200', rot.status === 200, rot.data);
check('refresh rotates token pair', typeof rot.data?.token === 'string' && rot.data?.refreshToken && rot.data.refreshToken !== reg.data.refreshToken);
check('old refresh token 401 after rotation', (await call('POST', '/api/auth/refresh', { body: { refreshToken: reg.data.refreshToken } })).status === 401);
check('rotated access token works', (await call('GET', '/api/auth/me', { token: rot.data.token })).status === 200);

const afterRot = await call('GET', '/api/auth/sessions', { token: rot.data.token });
check('sessions after rotation still 2', afterRot.status === 200 && afterRot.data?.sessions?.length === 2, afterRot.data);
const other = (afterRot.data?.sessions ?? []).find((s) => !s.current);
check('revoke other session 204', (await call('DELETE', `/api/auth/sessions/${other.id}`, { token: rot.data.token })).status === 204);
check('revoked session token 401 immediately', (await call('GET', '/api/auth/me', { token: login.data.token })).status === 401);
check('current session survives', (await call('GET', '/api/auth/me', { token: rot.data.token })).status === 200);
check('sessions left 1', (await call('GET', '/api/auth/sessions', { token: rot.data.token })).data?.sessions?.length === 1);
check('bad session uuid 400', (await call('DELETE', '/api/auth/sessions/not-a-uuid', { token: rot.data.token })).status === 400);
check('unknown session 404', (await call('DELETE', '/api/auth/sessions/00000000-0000-4000-8000-000000000000', { token: rot.data.token })).status === 404);
check('logout without token 400', (await call('POST', '/api/auth/logout', { body: {} })).status === 400);
check('refresh garbage 401', (await call('POST', '/api/auth/refresh', { body: { refreshToken: 'garbage' } })).status === 401);

check('logout 204', (await call('POST', '/api/auth/logout', { body: { refreshToken: rot.data.refreshToken } })).status === 204);
check('logged out access token 401', (await call('GET', '/api/auth/me', { token: rot.data.token })).status === 401);
check('logged out refresh token 401', (await call('POST', '/api/auth/refresh', { body: { refreshToken: rot.data.refreshToken } })).status === 401);

const login2 = await call('POST', '/api/auth/login', { body: { email, password } });
check('login after logout 200', login2.status === 200, login2.data);
check('logout-all 204', (await call('POST', '/api/auth/logout-all', { token: login2.data.token })).status === 204);
check('logout-all kills token', (await call('GET', '/api/auth/me', { token: login2.data.token })).status === 401);

check('me without token 401', (await call('GET', '/api/auth/me')).status === 401);
check('tampered token 401', (await call('GET', '/api/auth/me', { token: reg.data.token + 'x' })).status === 401);
check('unknown route 404', (await call('GET', '/nope')).status === 404);
check('invalid JSON 400', (await call('POST', '/api/auth/login', { body: '{bad json' })).status === 400);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) { console.log('failed: ' + failures.join(' | ')); process.exitCode = 1; }
