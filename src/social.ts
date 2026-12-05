import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import pool from './db';
import { config } from './config';
import { hashPassword } from './passwords';
import { findUserByEmail, PublicUser, toPublicUser, USER_FIELDS } from './users';

export type SocialProviderId = 'google' | 'github' | 'gitlab' | 'yandex';

export interface SocialIdentity {
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export interface SocialProviderInfo {
  id: SocialProviderId;
  name: string;
  enabled: boolean;
}

interface Credentials {
  clientId: string;
  clientSecret: string;
}

interface SocialProvider extends SocialProviderInfo {
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<string>;
  identity(accessToken: string): Promise<SocialIdentity>;
}

const PROVIDER_NAMES: Record<SocialProviderId, string> = {
  google: 'Google',
  github: 'GitHub',
  gitlab: 'GitLab',
  yandex: 'Yandex',
};

const PROVIDER_IDS = Object.keys(PROVIDER_NAMES) as SocialProviderId[];

function credentials(id: SocialProviderId): Credentials | null {
  const entry = config.social[id];
  return entry.clientId && entry.clientSecret
    ? { clientId: entry.clientId, clientSecret: entry.clientSecret }
    : null;
}

export function socialCallbackUrl(id: SocialProviderId): string {
  return `${config.appUrl}/api/auth/oauth/${id}/callback`;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

async function postForm(url: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
      'user-agent': 'CongixID/1.1',
    },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data) {
    throw new Error(`Token exchange failed with status ${response.status}.`);
  }
  return data;
}

async function getJson(url: string, accessToken: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/json',
      'user-agent': 'CongixID/1.1',
    },
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !data) {
    throw new Error(`Profile request failed with status ${response.status}.`);
  }
  return data;
}

function buildProvider(id: SocialProviderId): SocialProvider {
  const creds = credentials(id);
  const enabled = creds !== null;
  const redirectUri = socialCallbackUrl(id);

  if (id === 'google') {
    return {
      id,
      name: PROVIDER_NAMES[id],
      enabled,
      authorizeUrl: (state) => {
        if (!creds) return '';
        const params = new URLSearchParams({
          client_id: creds.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: 'openid email profile',
          state,
          prompt: 'select_account',
        });
        return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
      },
      exchange: async (code) => {
        if (!creds) throw new Error('Google is not configured.');
        const data = await postForm('https://oauth2.googleapis.com/token', {
          code,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        });
        return String(data.access_token ?? '');
      },
      identity: async (accessToken) => {
        const data = await getJson('https://openidconnect.googleapis.com/v1/userinfo', accessToken);
        return {
          email: String(data.email ?? '').trim().toLowerCase(),
          emailVerified: data.email_verified === true,
          name: typeof data.name === 'string' ? data.name : null,
        };
      },
    };
  }

  if (id === 'github') {
    return {
      id,
      name: PROVIDER_NAMES[id],
      enabled,
      authorizeUrl: (state) => {
        if (!creds) return '';
        const params = new URLSearchParams({
          client_id: creds.clientId,
          redirect_uri: redirectUri,
          scope: 'read:user user:email',
          state,
        });
        return `https://github.com/login/oauth/authorize?${params.toString()}`;
      },
      exchange: async (code) => {
        if (!creds) throw new Error('GitHub is not configured.');
        const data = await postForm('https://github.com/login/oauth/access_token', {
          code,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: redirectUri,
        });
        return String(data.access_token ?? '');
      },
      identity: async (accessToken) => {
        const profile = await getJson('https://api.github.com/user', accessToken);
        let email = typeof profile.email === 'string' ? profile.email.toLowerCase() : '';
        let verified = false;

        // A public profile email is not necessarily verified; the emails
        // endpoint is the only place GitHub reports verification.
        try {
          const emails = (await getJson('https://api.github.com/user/emails', accessToken)) as unknown;
          if (Array.isArray(emails)) {
            const list = emails as Array<Record<string, unknown>>;
            const primary = list.find((entry) => entry.primary === true && entry.verified === true);
            const anyVerified = list.find((entry) => entry.verified === true);
            const chosen = primary ?? anyVerified;
            if (chosen && typeof chosen.email === 'string') {
              email = chosen.email.toLowerCase();
              verified = true;
            }
          }
        } catch {
          verified = false;
        }

        return {
          email,
          emailVerified: verified,
          name: typeof profile.name === 'string' ? profile.name : null,
        };
      },
    };
  }

  if (id === 'gitlab') {
    return {
      id,
      name: PROVIDER_NAMES[id],
      enabled,
      authorizeUrl: (state) => {
        if (!creds) return '';
        const params = new URLSearchParams({
          client_id: creds.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: 'read_user',
          state,
        });
        return `https://gitlab.com/oauth/authorize?${params.toString()}`;
      },
      exchange: async (code) => {
        if (!creds) throw new Error('GitLab is not configured.');
        const data = await postForm('https://gitlab.com/oauth/token', {
          code,
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        });
        return String(data.access_token ?? '');
      },
      identity: async (accessToken) => {
        const data = await getJson('https://gitlab.com/api/v4/user', accessToken);
        return {
          email: String(data.email ?? '').trim().toLowerCase(),
          emailVerified: typeof data.confirmed_at === 'string',
          name: typeof data.name === 'string' ? data.name : null,
        };
      },
    };
  }

  return {
    id,
    name: PROVIDER_NAMES[id],
    enabled,
    authorizeUrl: (state) => {
      if (!creds) return '';
      const params = new URLSearchParams({
        client_id: creds.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        state,
      });
      return `https://oauth.yandex.ru/authorize?${params.toString()}`;
    },
    exchange: async (code) => {
      if (!creds) throw new Error('Yandex is not configured.');
      const data = await postForm('https://oauth.yandex.ru/token', {
        code,
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        grant_type: 'authorization_code',
      });
      return String(data.access_token ?? '');
    },
    identity: async (accessToken) => {
      const data = await getJson('https://login.yandex.ru/info?format=json', accessToken);
      const fallbackName = typeof data.real_name === 'string' ? data.real_name : data.display_name;
      return {
        email: String(data.default_email ?? '').trim().toLowerCase(),
        // Yandex only returns addresses the account has confirmed.
        emailVerified: Boolean(data.default_email),
        name: typeof fallbackName === 'string' ? fallbackName : null,
      };
    },
  };
}

export function socialProviders(): SocialProviderInfo[] {
  return PROVIDER_IDS.map((id) => {
    const provider = buildProvider(id);
    return { id: provider.id, name: provider.name, enabled: provider.enabled };
  });
}

export function findSocialProvider(value: string): SocialProvider | null {
  return (PROVIDER_IDS as string[]).includes(value)
    ? buildProvider(value as SocialProviderId)
    : null;
}

/**
 * State carried through the provider round trip. `returnTo` is an allowlisted
 * page on another Congix product (Congix Code signs in with these accounts),
 * which receives the one-time code instead of the Congix ID SPA.
 */
export interface SocialState {
  provider: SocialProviderId;
  returnTo: string | null;
}

export function signSocialState(provider: SocialProviderId, returnTo: string | null = null): string {
  return jwt.sign({ purpose: 'social_state', provider, returnTo }, config.jwtSecret, {
    expiresIn: '10m',
  });
}

export function readSocialState(token: string): SocialState | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    if (
      typeof payload === 'object' &&
      payload !== null &&
      payload.purpose === 'social_state' &&
      typeof payload.provider === 'string' &&
      (PROVIDER_IDS as string[]).includes(payload.provider)
    ) {
      return {
        provider: payload.provider as SocialProviderId,
        returnTo: typeof payload.returnTo === 'string' ? payload.returnTo : null,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** One-time code handed to the SPA so tokens never travel in a URL. */
export async function createSocialLoginCode(userId: string): Promise<string> {
  const code = randomBytes(32).toString('base64url');
  await pool.query(
    `INSERT INTO social_login_codes ("codeHash", "userId", "expiresAt")
     VALUES ($1, $2, now() + interval '10 minutes')`,
    [sha256(code), userId],
  );
  return code;
}

export async function consumeSocialLoginCode(code: string): Promise<string | null> {
  const result = await pool.query<{ userId: string }>(
    `UPDATE social_login_codes SET "usedAt" = now()
      WHERE "codeHash" = $1 AND "usedAt" IS NULL AND "expiresAt" > now()
      RETURNING "userId"`,
    [sha256(code)],
  );
  return result.rows[0]?.userId ?? null;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

/**
 * Social accounts are matched by verified email. A first-time sign-in creates a
 * normal `user` with an unusable random password, so password login stays off
 * until the person sets one through the reset flow.
 */
export async function findOrCreateSocialUser(identity: SocialIdentity): Promise<PublicUser> {
  const existing = await findUserByEmail(identity.email);
  if (existing) {
    return existing;
  }

  const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
  try {
    const result = await pool.query<PublicUser>(
      `INSERT INTO users (email, password, name, role, "emailVerifiedAt")
       VALUES ($1, $2, $3, 'user', now())
       RETURNING ${USER_FIELDS}`,
      [identity.email, passwordHash, identity.name],
    );
    return toPublicUser(result.rows[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const raced = await findUserByEmail(identity.email);
      if (raced) return raced;
    }
    throw error;
  }
}
