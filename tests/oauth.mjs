import { randomBytes, createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import pg from 'pg';
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4111';
let pass = 0; const failures = [];
function check(name, ok, info) { if (ok) { pass += 1; console.log('ok   ' + name); } else { failures.push(name); console.log('FAIL ' + name + (info === undefined ? '' : ' -> ' + JSON.stringify(info))); } }
async function call(method, path, { token, body, form, accept } = {}) {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (accept) headers.accept = accept;
  let payload;
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(BASE + path, { method, headers, body: payload, redirect: 'manual' });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, location: res.headers.get('location'), headers: res.headers };
}
const b64urlJson = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
const password = 'supersecret1';
const email = `m6-${Date.now()}@example.com`;
const redirectUri = 'https://app.example/cb';

const reg = await call('POST', '/api/auth/register', { body: { email, password } });
check('register 201', reg.status === 201, reg.data);
const userToken = reg.data.token;
const userId = reg.data.user.id;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query('UPDATE users SET role = $1 WHERE id = $2', ['admin', userId]);
await client.end();

const studentReg = await call('POST', '/api/auth/register', { body: { email: `m6-student-${Date.now()}@example.com`, password } });
const pubClient = await call('POST', '/api/admin/oauth/clients', { token: userToken, body: { name: 'Public app', redirectUris: [redirectUri], isPublic: true } });
check('register public client 201', pubClient.status === 201, pubClient.data);
check('public client has no secret', pubClient.data?.clientSecret === null, pubClient.data);
const clientId = pubClient.data.clientId;

const confClient = await call('POST', '/api/admin/oauth/clients', { token: userToken, body: { name: 'Server app', redirectUris: ['https://conf.example/cb'], isPublic: false } });
check('register confidential client 201', confClient.status === 201, confClient.data);
check('confidential client gets secret', typeof confClient.data?.clientSecret === 'string' && confClient.data.clientSecret.length > 20);
check('http redirect rejected 400', (await call('POST', '/api/admin/oauth/clients', { token: userToken, body: { name: 'bad', redirectUris: ['http://example.com/cb'], isPublic: true } })).status === 400);
check('client registration needs scope', (await call('POST', '/api/admin/oauth/clients', { token: studentReg.data.token, body: { name: 'x', redirectUris: ['https://a.example/cb'], isPublic: true } })).status === 403);

const discovery = await call('GET', '/.well-known/openid-configuration');
check('discovery 200', discovery.status === 200, discovery.data);
check('discovery issuer', discovery.data?.issuer === 'http://127.0.0.1:4111', discovery.data?.issuer);
check('discovery endpoints', String(discovery.data?.authorization_endpoint).endsWith('/oauth/authorize') && String(discovery.data?.jwks_uri).endsWith('/oauth/jwks.json'));
check('discovery PKCE + RS256', (discovery.data?.code_challenge_methods_supported ?? []).includes('S256') && (discovery.data?.id_token_signing_alg_values_supported ?? []).includes('RS256'));
check('discovery advertises client_credentials', (discovery.data?.grant_types_supported ?? []).includes('client_credentials'));

const jwks = await call('GET', '/oauth/jwks.json');
const jwk = jwks.data?.keys?.[0];
check('jwks 200 with RSA key', jwks.status === 200 && jwk?.kty === 'RSA' && jwk?.alg === 'RS256', jwk);

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const authUrl = (params) => '/oauth/authorize?' + new URLSearchParams(params).toString();
// First authorization asks for consent, the frontend then repeats it with a decision.
async function authorizeFlow(params, token) {
  let res = await call('GET', authUrl(params), { token });
  if (res.status === 200 && res.data?.consent_required === true) {
    res = await call('GET', authUrl({ ...params, decision: 'allow' }), { token });
  }
  return res;
}

check('authorize needs auth 401', (await call('GET', authUrl({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' }))).status === 401);

const browserAuthorize = await call('GET', authUrl({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'browser-state' }), { accept: 'text/html' });
check('unauthenticated browser is sent to the sign-in app', browserAuthorize.status === 302 && new URL(browserAuthorize.location).hash.startsWith('#/authorize?'), browserAuthorize.location);
check('invalid bearer token is rejected', (await call('GET', authUrl({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code' }), { token: 'invalid' })).status === 401);

const denied = await call('GET', authUrl({ client_id: clientId, redirect_uri: 'https://evil.example/cb', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' }), { token: userToken });
check('unregistered redirect 400 (no open redirect)', denied.status === 400 && !denied.location, denied.location);

const noPkce = await call('GET', authUrl({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code' }), { token: userToken });
check('authorize without PKCE redirects error', noPkce.status === 302 && new URL(noPkce.location).searchParams.get('error') === 'invalid_request', noPkce.location);

const badType = await call('GET', authUrl({ client_id: clientId, redirect_uri: redirectUri, response_type: 'token', code_challenge: challenge, code_challenge_method: 'S256' }), { token: userToken });
check('implicit flow rejected', badType.status === 302 && new URL(badType.location).searchParams.get('error') === 'unsupported_response_type', badType.location);

const badScope = await call('GET', authUrl({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', scope: 'admin:users' }), { token: userToken });
check('scope outside client rejected', badScope.status === 302 && new URL(badScope.location).searchParams.get('error') === 'invalid_scope', badScope.location);

const consentParams = { client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', nonce: 'test-oidc-nonce', scope: 'openid email profile' };
const consent = await call('GET', authUrl(consentParams), { token: userToken });
check('consent required first time', consent.status === 200 && consent.data?.consent_required === true, consent.data);
check('consent names the client', consent.data?.client?.name === 'Public app', consent.data?.client);
check('consent lists requested scopes', (consent.data?.scopes ?? []).includes('email'), consent.data?.scopes);
const deniedConsent = await call('GET', authUrl({ ...consentParams, decision: 'deny' }), { token: userToken });
check('consent deny redirects access_denied', deniedConsent.status === 302 && new URL(deniedConsent.location).searchParams.get('error') === 'access_denied', deniedConsent.location);
const auth = await call('GET', authUrl({ ...consentParams, decision: 'allow' }), { token: userToken });
const location = auth.location ? new URL(auth.location) : null;
const code = location?.searchParams.get('code');
check('authorize redirects with code', auth.status === 302 && !!code, location?.href);
check('state is echoed', location?.searchParams.get('state') === 'xyz');
const remembered = await call('GET', authUrl(consentParams), { token: userToken });
check('consent remembered for the client', remembered.status === 302 && !!new URL(remembered.location).searchParams.get('code'), remembered.location);

check('token without verifier 400', (await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: redirectUri } })).data?.error === 'invalid_request');
check('token with wrong verifier 400', (await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: redirectUri, code_verifier: 'wrong-verifier' } })).data?.error === 'invalid_grant');

const auth2 = await authorizeFlow({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', nonce: 'test-oidc-nonce', scope: 'openid email profile' }, userToken);
const code2 = new URL(auth2.location).searchParams.get('code');
const exchanged = await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: clientId, code: code2, redirect_uri: redirectUri, code_verifier: verifier } });
check('code exchange 200', exchanged.status === 200, exchanged.data);
check('token response shape', exchanged.data?.token_type === 'Bearer' && typeof exchanged.data?.access_token === 'string' && typeof exchanged.data?.refresh_token === 'string' && exchanged.data?.expires_in === 900, exchanged.data);
check('scope returned', exchanged.data?.scope === 'openid email profile', exchanged.data?.scope);
check('id_token present', typeof exchanged.data?.id_token === 'string');

const idToken = exchanged.data.id_token;
const [header, payload, signature] = idToken.split('.');
const idHeader = b64urlJson(header);
const idClaims = b64urlJson(payload);
const publicKey = createPublicKey({ key: { kty: jwk.kty, n: jwk.n, e: jwk.e }, format: 'jwk' });
const signatureValid = verifySignature('RSA-SHA256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url'));
check('id_token RS256 signature verifies', signatureValid && idHeader.alg === 'RS256', idHeader);
check('id_token claims', idClaims.iss === 'http://127.0.0.1:4111' && idClaims.aud === clientId && idClaims.sub === userId && idClaims.email === email && idClaims.email_verified === false && idClaims.nonce === 'test-oidc-nonce', idClaims);

check('code replay invalid_grant', (await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: clientId, code: code2, redirect_uri: redirectUri, code_verifier: verifier } })).data?.error === 'invalid_grant');

const auth3 = await authorizeFlow({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' }, userToken);
const code3 = new URL(auth3.location).searchParams.get('code');
check('redirect_uri mismatch invalid_grant', (await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: clientId, code: code3, redirect_uri: 'https://app.example/other', code_verifier: verifier } })).data?.error === 'invalid_grant');

const auth4 = await authorizeFlow({ client_id: confClient.data.clientId, redirect_uri: 'https://conf.example/cb', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' }, userToken);
const code4 = new URL(auth4.location).searchParams.get('code');
const noSecret = await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: confClient.data.clientId, code: code4, redirect_uri: 'https://conf.example/cb', code_verifier: verifier } });
check('confidential client requires secret', noSecret.status === 401 && noSecret.data?.error === 'invalid_client', noSecret.data);
const withSecret = await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', client_id: confClient.data.clientId, client_secret: confClient.data.clientSecret, code: code4, redirect_uri: 'https://conf.example/cb', code_verifier: verifier } });
check('confidential client with secret 200', withSecret.status === 200, withSecret.data);

const firebaseRedirectUri = 'https://firebase.example/cb';
const firebaseClient = await call('POST', '/api/admin/oauth/clients', {
  token: userToken,
  body: { name: 'Firebase OIDC client', redirectUris: [firebaseRedirectUri], isPublic: false },
});
const firebaseParams = {
  client_id: firebaseClient.data.clientId,
  redirect_uri: firebaseRedirectUri,
  response_type: 'code',
  scope: 'openid email profile',
  nonce: 'firebase-oidc-nonce',
};
const firebaseConsent = await call('GET', authUrl(firebaseParams), {
  token: userToken,
  accept: 'application/json',
});
const firebaseConsentURL = firebaseConsent.data?.consent_url
  ? new URL(firebaseConsent.data.consent_url)
  : null;
const firebaseConsentPage = firebaseConsentURL
  ? await call('GET', firebaseConsentURL.pathname + firebaseConsentURL.search)
  : null;
check('confidential OIDC client requires consent in browser flow', firebaseConsent.status === 200 && firebaseConsent.data?.consent_required === true, firebaseConsent.data);
const firebaseConsentTicket = firebaseConsentURL?.searchParams.get('ticket');
const firebaseApproved = firebaseConsentTicket
  ? await call('POST', '/oauth/consent', { form: { ticket: firebaseConsentTicket, decision: 'allow' } })
  : null;
check('OIDC consent page renders the requesting app', firebaseConsentPage?.status === 200 && typeof firebaseConsentPage.data === 'string' && firebaseConsentPage.data.includes('Firebase OIDC client'), firebaseConsentPage?.status);
const firebaseRedirect = firebaseApproved?.location ? new URL(firebaseApproved.location) : null;
const firebaseCode = firebaseRedirect?.searchParams.get('code');
check('confidential OIDC browser receives authorization code', firebaseApproved?.status === 302 && !!firebaseCode, firebaseApproved?.location);
const firebaseToken = await call('POST', '/oauth/token', {
  form: {
    grant_type: 'authorization_code',
    client_id: firebaseClient.data.clientId,
    client_secret: firebaseClient.data.clientSecret,
    code: firebaseCode,
    redirect_uri: firebaseParams.redirect_uri,
  },
});
const firebaseIdClaims = typeof firebaseToken.data?.id_token === 'string'
  ? b64urlJson(firebaseToken.data.id_token.split('.')[1])
  : null;
check('confidential OIDC code exchange supports no PKCE verifier', firebaseToken.status === 200, firebaseToken.data);
check('OIDC nonce survives authorization and consent', firebaseIdClaims?.nonce === 'firebase-oidc-nonce', firebaseIdClaims);

const userinfo = await call('GET', '/oauth/userinfo', { token: exchanged.data.access_token });
check('userinfo by oauth access token', userinfo.status === 200 && userinfo.data?.sub === userId && userinfo.data?.email === email, userinfo.data);

const refreshed = await call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', client_id: clientId, refresh_token: exchanged.data.refresh_token } });
check('refresh_token grant 200', refreshed.status === 200 && typeof refreshed.data?.access_token === 'string', refreshed.data);
check('refresh rotates', refreshed.data?.refresh_token !== exchanged.data.refresh_token);
const clientB = await call('POST', '/api/admin/oauth/clients', { token: userToken, body: { name: 'Other app', redirectUris: ['https://other.example/cb'], isPublic: true } });

// Browser flow: a redirect to the HTML consent page opened with a one-use ticket.
const htmlAuth = await call('GET', authUrl({ client_id: clientB.data.clientId, redirect_uri: 'https://other.example/cb', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'html-state' }), { token: userToken, accept: 'text/html' });
check('browser is redirected to the consent page', htmlAuth.status === 302 && String(htmlAuth.location).includes('/oauth/consent?ticket='), htmlAuth.location);
const consentUrl = new URL(htmlAuth.location);
const page = await call('GET', consentUrl.pathname + consentUrl.search);
check('consent page renders html', page.status === 200 && typeof page.data === 'string' && page.data.includes('Other app'), page.status);
check('consent page lists scopes without scripts', typeof page.data === 'string' && page.data.includes('<code>openid</code>') && !page.data.includes('<script'), page.status);
const csp = page.headers.get('content-security-policy');
check('consent page has a strict CSP', (csp ?? '').includes("default-src 'none'"), csp);
check('invalid consent ticket rejected', (await call('GET', '/oauth/consent?ticket=garbage')).status === 400);

const denyTicket = consentUrl.searchParams.get('ticket');
const deniedHtml = await call('POST', '/oauth/consent', { form: { ticket: denyTicket, decision: 'deny' } });
check('consent page deny redirects access_denied', deniedHtml.status === 302 && new URL(deniedHtml.location).searchParams.get('error') === 'access_denied', deniedHtml.location);

const htmlAuth2 = await call('GET', authUrl({ client_id: clientB.data.clientId, redirect_uri: 'https://other.example/cb', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'html-state' }), { token: userToken, accept: 'text/html' });
const allowTicket = new URL(htmlAuth2.location).searchParams.get('ticket');
const approved = await call('POST', '/oauth/consent', { form: { ticket: allowTicket, decision: 'allow' } });
const approvedUrl = approved.location ? new URL(approved.location) : null;
check('consent page allow redirects with code', approved.status === 302 && !!approvedUrl?.searchParams.get('code') && approvedUrl?.searchParams.get('state') === 'html-state', approved.location);
check('consent ticket is single use', (await call('POST', '/oauth/consent', { form: { ticket: allowTicket, decision: 'allow' } })).status === 400);
const silentClient = await call('POST', '/api/admin/oauth/clients', { token: userToken, body: { name: 'Silent app', redirectUris: ['https://silent.example/cb'], isPublic: true } });
const promptNone = await call('GET', authUrl({ client_id: silentClient.data.clientId, redirect_uri: 'https://silent.example/cb', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', prompt: 'none' }), { token: userToken });
check('prompt=none without consent redirects consent_required', promptNone.status === 302 && new URL(promptNone.location).searchParams.get('error') === 'consent_required', promptNone.location);
check('refresh token bound to its client', (await call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', client_id: clientB.data.clientId, refresh_token: refreshed.data.refresh_token } })).data?.error === 'invalid_grant');
check('confidential refresh needs secret', (await call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', client_id: confClient.data.clientId, refresh_token: withSecret.data.refresh_token } })).status === 401);
check('confidential refresh with secret 200', (await call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', client_id: confClient.data.clientId, client_secret: confClient.data.clientSecret, refresh_token: withSecret.data.refresh_token } })).status === 200);
check('old refresh token invalid', (await call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', client_id: clientId, refresh_token: exchanged.data.refresh_token } })).data?.error === 'invalid_grant');
check('unsupported grant 400', (await call('POST', '/oauth/token', { form: { grant_type: 'password', client_id: clientId } })).data?.error === 'unsupported_grant_type');

// client_credentials: a confidential client acting as itself.
const machine = await call('POST', '/oauth/token', { form: { grant_type: 'client_credentials', client_id: confClient.data.clientId, client_secret: confClient.data.clientSecret } });
check('client_credentials 200', machine.status === 200 && typeof machine.data?.access_token === 'string', machine.data);
check('client_credentials has no refresh token', machine.data?.refresh_token === undefined, machine.data);
check('client_credentials default scopes', machine.data?.scope === 'openid profile email', machine.data?.scope);
check('client_credentials wrong secret 401', (await call('POST', '/oauth/token', { form: { grant_type: 'client_credentials', client_id: confClient.data.clientId, client_secret: 'wrong' } })).status === 401);
check('client_credentials public client rejected', (await call('POST', '/oauth/token', { form: { grant_type: 'client_credentials', client_id: clientId, client_secret: 'x' } })).data?.error === 'unauthorized_client');
check('client_credentials scope outside client', (await call('POST', '/oauth/token', { form: { grant_type: 'client_credentials', client_id: confClient.data.clientId, client_secret: confClient.data.clientSecret, scope: 'admin:users' } })).data?.error === 'invalid_scope');
const machineInfo = await call('GET', '/oauth/userinfo', { token: machine.data.access_token });
check('userinfo for a client token', machineInfo.status === 200 && machineInfo.data?.sub === confClient.data.clientId && machineInfo.data?.client_id === confClient.data.clientId, machineInfo.data);
check('client token rejected on user API', (await call('GET', '/api/auth/me', { token: machine.data.access_token })).status === 401);

// Machine tokens are stored, so an admin can revoke one before it expires.
const revokePath = `/api/admin/oauth/clients/${confClient.data.clientId}/revoke-tokens`;
check('student cannot revoke client tokens', (await call('POST', revokePath, { token: studentReg.data.token })).status === 403);
const revoked = await call('POST', revokePath, { token: userToken });
check('revoke client tokens 200', revoked.status === 200 && revoked.data?.revoked >= 1, revoked.data);
check('revoked machine token rejected', (await call('GET', '/oauth/userinfo', { token: machine.data.access_token })).status === 401);
const reissued = await call('POST', '/oauth/token', { form: { grant_type: 'client_credentials', client_id: confClient.data.clientId, client_secret: confClient.data.clientSecret } });
check('new machine token after revoke works', reissued.status === 200 && (await call('GET', '/oauth/userinfo', { token: reissued.data.access_token })).status === 200);

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) { console.log('failed: ' + failures.join(' | ')); process.exitCode = 1; }
