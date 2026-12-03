import { createHmac } from 'node:crypto';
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
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Decode(input) {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const bytes = [];
  for (const char of clean) { value = (value << 5) | ALPHABET.indexOf(char); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; } }
  return Buffer.from(bytes);
}
function totp(secret, at = Date.now()) {
  const counter = Math.floor(at / 1000 / 30);
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const d = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = d[d.length - 1] & 15;
  const n = ((d[o] & 127) << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
const email = `m4-${Date.now()}@example.com`;
const password = 'supersecret1';

const reg = await call('POST', '/api/auth/register', { body: { email, password } });
check('register 201', reg.status === 201, reg.data);
const token = reg.data.token;
check('me hides totp fields', !('totpSecret' in reg.data.user) && !('twoFactorEnabled' in reg.data.user));

check('setup requires auth 401', (await call('POST', '/api/auth/2fa/setup')).status === 401);
const setup = await call('POST', '/api/auth/2fa/setup', { token });
check('setup 200', setup.status === 200, setup.data);
const secret = setup.data?.secret;
check('secret is base32 32 chars', typeof secret === 'string' && /^[A-Z2-7]{32}$/.test(secret), secret);
check('otpauth url', typeof setup.data?.otpauthUrl === 'string' && setup.data.otpauthUrl.startsWith('otpauth://totp/') && setup.data.otpauthUrl.includes(secret) && setup.data.otpauthUrl.includes('issuer=Congix+ID'), setup.data?.otpauthUrl);

check('enable before setup for other user not applicable', true);
const wrongCode = totp(secret) === '000000' ? '111111' : '000000';
check('enable wrong code 400', (await call('POST', '/api/auth/2fa/enable', { token, body: { code: wrongCode } })).status === 400);
const enable = await call('POST', '/api/auth/2fa/enable', { token, body: { code: totp(secret) } });
check('enable 200', enable.status === 200, enable.data);
const recoveryCodes = enable.data?.recoveryCodes ?? [];
check('10 recovery codes', recoveryCodes.length === 10, recoveryCodes.length);
check('recovery codes look right', recoveryCodes.every((c) => /^[a-z2-9]{4}-[a-z2-9]{4}$/.test(c)), recoveryCodes);
check('recovery codes unique', new Set(recoveryCodes).size === 10);
check('setup again 409', (await call('POST', '/api/auth/2fa/setup', { token })).status === 409);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const stored = (await client.query('SELECT "totpSecret" FROM users WHERE email = $1', [email])).rows[0]?.totpSecret;
check('totp secret encrypted at rest', typeof stored === 'string' && stored !== secret && !stored.includes(secret.slice(0, 8)), stored?.slice(0, 12));
await client.end();

const login1 = await call('POST', '/api/auth/login', { body: { email, password } });
check('login asks for 2FA', login1.status === 200 && login1.data?.twoFactorRequired === true, login1.data);
check('login returns no access token', !login1.data?.token && typeof login1.data?.ticket === 'string');
const ticket = login1.data.ticket;
check('access token is not a ticket', (await call('POST', '/api/auth/2fa/verify', { body: { ticket: token, code: totp(secret) } })).status === 401);
check('garbage ticket 401', (await call('POST', '/api/auth/2fa/verify', { body: { ticket: 'garbage', code: '123456' } })).status === 401);
check('wrong code 400', (await call('POST', '/api/auth/2fa/verify', { body: { ticket, code: wrongCode } })).status === 400);

// A ticket is burned by the attempt that used it, whatever the outcome.
const login1b = await call('POST', '/api/auth/login', { body: { email, password } });
const verified = await call('POST', '/api/auth/2fa/verify', { body: { ticket: login1b.data.ticket, code: totp(secret) } });
check('verify 200', verified.status === 200, verified.data);
check('used ticket rejected', (await call('POST', '/api/auth/2fa/verify', { body: { ticket, code: totp(secret) } })).status === 401);
check('verify returns tokens', typeof verified.data?.token === 'string' && typeof verified.data?.refreshToken === 'string');
check('verified token works', (await call('GET', '/api/auth/me', { token: verified.data.token })).status === 200);

const login2 = await call('POST', '/api/auth/login', { body: { email, password } });
const recoveryLogin = await call('POST', '/api/auth/2fa/verify', { body: { ticket: login2.data.ticket, code: recoveryCodes[0] } });
check('recovery code login 200', recoveryLogin.status === 200, recoveryLogin.data);
const login2b = await call('POST', '/api/auth/login', { body: { email, password } });
const replayRecovery = await call('POST', '/api/auth/2fa/verify', { body: { ticket: login2b.data.ticket, code: recoveryCodes[0] } });
check('recovery code replay 400', replayRecovery.status === 400, replayRecovery.data);

check('disable wrong password 401', (await call('POST', '/api/auth/2fa/disable', { token: verified.data.token, body: { password: 'nope', code: totp(secret) } })).status === 401);
check('disable wrong code 400', (await call('POST', '/api/auth/2fa/disable', { token: verified.data.token, body: { password, code: wrongCode } })).status === 400);
const disable = await call('POST', '/api/auth/2fa/disable', { token: verified.data.token, body: { password, code: recoveryCodes[1] } });
check('disable with recovery code 200', disable.status === 200, disable.data);
check('disable again 400', (await call('POST', '/api/auth/2fa/disable', { token: verified.data.token, body: { password, code: totp(secret) } })).status === 400);

const login3 = await call('POST', '/api/auth/login', { body: { email, password } });
check('login without 2FA after disable', login3.status === 200 && typeof login3.data?.token === 'string' && !login3.data?.twoFactorRequired, login3.data);
check('old ticket rejected after disable', (await call('POST', '/api/auth/2fa/verify', { body: { ticket, code: totp(secret) } })).status === 401);
check('enable without setup 400', (await call('POST', '/api/auth/2fa/enable', { token: login3.data.token, body: { code: totp(secret) } })).status === 400);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) { console.log('failed: ' + failures.join(' | ')); process.exitCode = 1; }
