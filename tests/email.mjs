import { readFileSync } from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4111';
const MAIL = process.env.MAIL_LOG ?? '/tmp/pgtest/mail.log';
const API_LOG = process.env.API_LOG ?? '/tmp/pgtest/api1.log';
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tokens = (path) => {
  let text = ''; try { text = readFileSync(MAIL, 'utf8'); } catch { return []; }
  const flat = text.replace(/=\r?\n/g, '').replace(/=3D/g, '=').replace(/=3F/g, '?');
  return [...flat.matchAll(new RegExp(path + '\\?token=([A-Za-z0-9_-]+)', 'g'))].map((m) => m[1]);
};
const mailCount = () => { try { return (readFileSync(MAIL, 'utf8').match(/===== MESSAGE =====/g) ?? []).length; } catch { return 0; } };

const email = `m3-${Date.now()}@example.com`;
const password = 'supersecret1';
const newPassword = 'evenbetterpass2';

const verifyBefore = tokens('verify-email').length;
const mailsBefore = mailCount();

const reg = await call('POST', '/api/auth/register', { body: { email, password } });
check('register 201', reg.status === 201, reg.data);
check('register emailVerified=false', reg.data?.user?.emailVerified === false, reg.data?.user);

await sleep(400);
check('SMTP delivered verification mail', mailCount() === mailsBefore + 1, mailCount());
check('verification token present in message', tokens('verify-email').length === verifyBefore + 1, tokens('verify-email').length);
check('token not written to API log', !readFileSync(API_LOG, 'utf8').includes('[mail]'));
const verifyToken = tokens('verify-email').at(-1);

const repeat = await call('POST', '/api/auth/verify-email/request', { body: { email } });
check('verify request 202', repeat.status === 202, repeat.data);
check('verify request generic message', repeat.data?.message === 'If that address exists, a verification email has been sent.', repeat.data);
await sleep(400);
check('cooldown suppresses second email', tokens('verify-email').length === verifyBefore + 1, tokens('verify-email').length);

const unknown = await call('POST', '/api/auth/verify-email/request', { body: { email: `nobody-${Date.now()}@example.com` } });
check('unknown email same 202 + message', unknown.status === 202 && unknown.data?.message === repeat.data?.message, unknown.data);
await sleep(300);
check('no mail for unknown address', mailCount() === mailsBefore + 1, mailCount());

check('confirm garbage 400', (await call('POST', '/api/auth/verify-email/confirm', { body: { token: 'garbage' } })).status === 400);
check('confirm ok 200', (await call('POST', '/api/auth/verify-email/confirm', { body: { token: verifyToken } })).status === 200);
check('confirm replay 400', (await call('POST', '/api/auth/verify-email/confirm', { body: { token: verifyToken } })).status === 400);

const login = await call('POST', '/api/auth/login', { body: { email, password } });
check('login after verify 200', login.status === 200, login.data);
check('emailVerified=true after confirm', login.data?.user?.emailVerified === true, login.data?.user);
const sessionToken = login.data.token;

await call('POST', '/api/auth/verify-email/request', { body: { email } });
await sleep(400);
check('no new mail once verified', tokens('verify-email').length === verifyBefore + 1, tokens('verify-email').length);

const resetUnknown = await call('POST', '/api/auth/password/reset/request', { body: { email: `nobody-${Date.now()}@example.com` } });
const resetKnown = await call('POST', '/api/auth/password/reset/request', { body: { email } });
check('reset request 202 known+unknown', resetKnown.status === 202 && resetUnknown.status === 202, [resetKnown, resetUnknown]);
check('reset generic message same', resetKnown.data?.message === resetUnknown.data?.message && resetKnown.data?.message === 'If that address exists, a password reset email has been sent.', resetKnown.data);
await sleep(400);
check('SMTP delivered reset mail', tokens('reset-password').length === 1, tokens('reset-password').length);
const resetToken = tokens('reset-password').at(-1);

await call('POST', '/api/auth/password/reset/request', { body: { email } });
await sleep(400);
check('reset cooldown suppresses second email', tokens('reset-password').length === 1, tokens('reset-password').length);

check('reset short password 400', (await call('POST', '/api/auth/password/reset/confirm', { body: { token: resetToken, password: 'short' } })).status === 400);
check('reset garbage token 400', (await call('POST', '/api/auth/password/reset/confirm', { body: { token: 'garbage', password: newPassword } })).status === 400);

const reset = await call('POST', '/api/auth/password/reset/confirm', { body: { token: resetToken, password: newPassword } });
check('reset 200', reset.status === 200, reset.data);
check('reset revokes sessions', (await call('GET', '/api/auth/me', { token: sessionToken })).status === 401);
check('reset token replay 400', (await call('POST', '/api/auth/password/reset/confirm', { body: { token: resetToken, password: 'anotherpass3' } })).status === 400);
check('old password 401', (await call('POST', '/api/auth/login', { body: { email, password } })).status === 401);
check('new password 200', (await call('POST', '/api/auth/login', { body: { email, password: newPassword } })).status === 200);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) { console.log('failed: ' + failures.join(' | ')); process.exitCode = 1; }
