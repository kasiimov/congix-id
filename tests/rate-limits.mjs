const BASE = process.env.RATE_LIMIT_BASE_URL ?? 'http://127.0.0.1:4112';
let pass = 0; const failures = [];
function check(name, ok, info) { if (ok) { pass += 1; console.log('ok   ' + name); } else { failures.push(name); console.log('FAIL ' + name + (info === undefined ? '' : ' -> ' + JSON.stringify(info))); } }
async function call(method, path, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
const email = `rate-${Date.now()}@example.com`;
const password = 'supersecret1';

check('register 201', (await call('POST', '/api/auth/register', { body: { email, password } })).status === 201);
for (let i = 1; i <= 3; i += 1) {
  check(`wrong password attempt ${i} -> 401`, (await call('POST', '/api/auth/login', { body: { email, password: 'nope' + i } })).status === 401);
}
const blocked = await call('POST', '/api/auth/login', { body: { email, password } });
check('4th login for same account -> 429', blocked.status === 429, blocked.data);
check('429 has Retry-After', Number(blocked.headers.get('retry-after')) > 0, blocked.headers.get('retry-after'));
check('429 has generic message', blocked.data?.error === 'Too many attempts. Try again later.', blocked.data);

const otherAccount = await call('POST', '/api/auth/login', { body: { email: `nobody-${Date.now()}@example.com`, password } });
check('other account still 401, not 429', otherAccount.status === 401, otherAccount.data);

let ipBlocked = null;
for (let i = 0; i < 30; i += 1) {
  const r = await call('POST', '/api/auth/refresh', { body: { refreshToken: 'garbage' } });
  if (r.status === 429) { ipBlocked = r; break; }
  if (r.status !== 401) { check(`refresh attempt ${i} -> 401`, false, r); break; }
}
check('IP limiter eventually -> 429', ipBlocked !== null);
check('IP 429 has Retry-After', ipBlocked !== null && Number(ipBlocked.headers.get('retry-after')) > 0);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) { console.log('failed: ' + failures.join(' | ')); process.exitCode = 1; }
