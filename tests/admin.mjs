import pg from 'pg';
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4111';
let pass = 0; const failures = [];
function check(name, ok, info) { if (ok) { pass += 1; console.log('ok   ' + name); } else { failures.push(name); console.log('FAIL ' + name + (info === undefined ? '' : ' -> ' + JSON.stringify(info))); } }
async function call(method, path, { token, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
const password = 'supersecret1';
const adminEmail = `m5-admin-${Date.now()}@example.com`;
const userEmail = `m5-user-${Date.now()}@example.com`;

const adminReg = await call('POST', '/api/auth/register', { body: { email: adminEmail, password } });
const userReg = await call('POST', '/api/auth/register', { body: { email: userEmail, password } });
check('two users registered', adminReg.status === 201 && userReg.status === 201);
const studentToken = userReg.data.token;
const adminId = adminReg.data.user.id;
const userId = userReg.data.user.id;

check('student token has no admin scope', !claims(adminReg.data.token).scopes.includes('admin:users'), claims(adminReg.data.token).scopes);
check('student cannot list users 403', (await call('GET', '/api/admin/users', { token: studentToken })).status === 403);
check('anonymous cannot list users 401', (await call('GET', '/api/admin/users')).status === 401);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query('UPDATE users SET role = $1 WHERE id = $2', ['admin', adminId]);
await client.end();

// Same (stale) token: the role comes from the database, not from the JWT.
const adminToken = adminReg.data.token;
const list = await call('GET', '/api/admin/users?limit=2', { token: adminToken });
check('promoted user can list with old token 200', list.status === 200, list.data);
check('pagination limit respected', list.data?.users?.length <= 2, list.data?.users?.length);
check('total reported', typeof list.data?.total === 'number' && list.data.total >= 2, list.data?.total);
const me = await call('GET', '/api/auth/me', { token: adminToken });
check('me reflects current role', me.data?.user?.role === 'admin' && me.data?.scopes?.includes('admin:users'), me.data);

const search = await call('GET', `/api/admin/users?q=${encodeURIComponent('m5-user')}`, { token: adminToken });
check('search finds the user', search.data?.users?.some((u) => u.id === userId), search.data?.users?.length);

check('role change 200', (await call('PATCH', `/api/admin/users/${userId}/role`, { token: adminToken, body: { role: 'teacher' } })).status === 200);
const userMe = await call('GET', '/api/auth/me', { token: studentToken });
check('role change applies to live session', userMe.data?.user?.role === 'teacher' && userMe.data?.scopes?.includes('courses:manage'), userMe.data);
check('cannot change own role 400', (await call('PATCH', `/api/admin/users/${adminId}/role`, { token: adminToken, body: { role: 'student' } })).status === 400);
check('invalid role 400', (await call('PATCH', `/api/admin/users/${userId}/role`, { token: adminToken, body: { role: 'root' } })).status === 400);
check('unknown user 404', (await call('PATCH', '/api/admin/users/00000000-0000-4000-8000-000000000000/role', { token: adminToken, body: { role: 'student' } })).status === 404);

check('block 200', (await call('POST', `/api/admin/users/${userId}/block`, { token: adminToken })).status === 200);
check('blocked session dies 401', (await call('GET', '/api/auth/me', { token: studentToken })).status === 401);
check('blocked login 403', (await call('POST', '/api/auth/login', { body: { email: userEmail, password } })).status === 403);
check('cannot block self 400', (await call('POST', `/api/admin/users/${adminId}/block`, { token: adminToken })).status === 400);
const blocked = await call('GET', `/api/admin/users?q=${encodeURIComponent('m5-user')}`, { token: adminToken });
check('list shows blockedAt', blocked.data?.users?.find((u) => u.id === userId)?.blockedAt !== null, blocked.data?.users?.find((u) => u.id === userId));

check('unblock 200', (await call('POST', `/api/admin/users/${userId}/unblock`, { token: adminToken })).status === 200);
check('unblocked login 200', (await call('POST', '/api/auth/login', { body: { email: userEmail, password } })).status === 200);

const audit = await call('GET', '/api/admin/audit?limit=100', { token: adminToken });
const actions = (audit.data?.entries ?? []).map((e) => e.action);
check('audit 200', audit.status === 200, audit.data);
check('audit has login', actions.includes('login'), actions);
check('audit has role_changed', actions.includes('role_changed'), actions);
check('audit has user_blocked and unblocked', actions.includes('user_blocked') && actions.includes('user_unblocked'), actions);
check('audit entries carry actor', (audit.data?.entries ?? []).every((e) => 'actorId' in e && 'createdAt' in e));
check('teacher cannot read audit 403', (await call('GET', '/api/admin/audit', { token: (await call('POST', '/api/auth/login', { body: { email: userEmail, password } })).data.token })).status === 403);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) { console.log('failed: ' + failures.join(' | ')); process.exitCode = 1; }
