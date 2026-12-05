import { createPrivateKey, createPublicKey, generateKeyPairSync, KeyObject } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config';
import { PublicUser } from './users';

const ID_TOKEN_TTL = '10m';

let privateKey: KeyObject | null = null;
let publicKey: KeyObject | null = null;

/**
 * Uses OIDC_PRIVATE_KEY (PEM) when configured. In development an ephemeral key
 * is generated, so ID tokens stop validating after a restart — acceptable
 * locally, rejected in production by config.
 */
function ensureKeys(): { privateKey: KeyObject; publicKey: KeyObject } {
  if (privateKey && publicKey) {
    return { privateKey, publicKey };
  }

  const pem = process.env.OIDC_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();
  if (pem) {
    privateKey = createPrivateKey(pem);
    publicKey = createPublicKey(privateKey);
  } else {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    privateKey = pair.privateKey;
    publicKey = pair.publicKey;
  }

  return { privateKey, publicKey };
}

export function jwks(): { keys: Record<string, unknown>[] } {
  const { publicKey: key } = ensureKeys();
  const jwk = key.export({ format: 'jwk' }) as Record<string, unknown>;
  return { keys: [{ ...jwk, kid: config.oidc.keyId, use: 'sig', alg: 'RS256' }] };
}

export function signIdToken(user: PublicUser, clientId: string, scopes: string[], nonce?: string | null): string {
  const { privateKey: key } = ensureKeys();
  const claims: Record<string, unknown> = {};

  if (nonce) {
    claims.nonce = nonce;
  }
  if (scopes.includes('profile')) {
    claims.name = user.name;
  }
  if (scopes.includes('email')) {
    claims.email = user.email;
    claims.email_verified = user.emailVerified;
  }

  return jwt.sign({ ...claims, role: user.role }, key, {
    algorithm: 'RS256',
    keyid: config.oidc.keyId,
    issuer: config.oidc.issuer,
    audience: clientId,
    subject: user.id,
    expiresIn: ID_TOKEN_TTL,
  });
}

export function discoveryDocument() {
  return {
    issuer: config.oidc.issuer,
    authorization_endpoint: `${config.oidc.issuer}/oauth/authorize`,
    token_endpoint: `${config.oidc.issuer}/oauth/token`,
    userinfo_endpoint: `${config.oidc.issuer}/oauth/userinfo`,
    jwks_uri: `${config.oidc.issuer}/oauth/jwks.json`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['openid', 'profile', 'email'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'none'],
  };
}
