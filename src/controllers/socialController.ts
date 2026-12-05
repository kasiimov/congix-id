import { Request, Response } from 'express';
import { config } from '../config';
import { sessionContext } from '../requestContext';
import { createSession } from '../sessions';
import { findPublicUser, isUserBlocked } from '../users';
import { accessTokenResponse } from '../tokens';
import { recordAudit } from '../audit';
import {
  consumeSocialLoginCode,
  createSocialLoginCode,
  findOrCreateSocialUser,
  findSocialProvider,
  readSocialState,
  signSocialState,
  socialProviders,
} from '../social';

// Where the Congix ID SPA picks the result up.
const RETURN_URL = `${config.appUrl}/app#/social`;

/**
 * Another Congix product may ask to receive the result instead: it passes
 * ?return=<page> when starting, and only its own origins are accepted, so the
 * flow cannot be used to hand a sign-in code to a foreign site.
 */
function readReturnTo(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) {
    return null;
  }

  try {
    const url = new URL(raw);
    const appOrigin = new URL(config.appUrl).origin;
    const allowed = url.origin === appOrigin || config.cors.origins.includes(url.origin);
    if (!allowed) {
      return null;
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url.hostname))) {
      return null;
    }
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

/** Redirect back either to the SPA or to the requesting product's page. */
function finish(
  res: Response,
  returnTo: string | null,
  params: Record<string, string>,
): void {
  const query = new URLSearchParams(params).toString();
  if (returnTo) {
    res.redirect(302, `${returnTo}?${query}`);
    return;
  }
  res.redirect(302, `${RETURN_URL}?${query}`);
}

function redirectWithError(
  res: Response,
  code: string,
  returnTo: string | null = null,
  provider: string | null = null,
): void {
  const params: Record<string, string> = { error: code };
  if (provider) {
    params.provider = provider;
  }
  finish(res, returnTo, params);
}

export function listSocialProviders(_req: Request, res: Response): void {
  res.json({ providers: socialProviders() });
}

export function startSocialLogin(req: Request, res: Response): void {
  const provider = findSocialProvider(String(req.params.provider ?? ''));
  if (!provider) {
    res.status(404).json({ error: 'Unknown sign-in provider.' });
    return;
  }
  if (!provider.enabled) {
    res.status(503).json({ error: `${provider.name} sign-in is not configured.` });
    return;
  }

  const returnTo = readReturnTo(req.query.return);
  res.redirect(302, provider.authorizeUrl(signSocialState(provider.id, returnTo)));
}

export async function socialCallback(req: Request, res: Response): Promise<void> {
  const provider = findSocialProvider(String(req.params.provider ?? ''));
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const saved = readSocialState(state);

  if (!provider || !provider.enabled) {
    redirectWithError(res, 'provider', saved?.returnTo ?? null, provider?.id ?? null);
    return;
  }

  // The state token is what stops a forged callback from logging somebody in.
  if (!code || !saved || saved.provider !== provider.id) {
    redirectWithError(res, 'expired', saved?.returnTo ?? null, provider.id);
    return;
  }

  const returnTo = saved.returnTo;

  try {
    const accessToken = await provider.exchange(code);
    if (!accessToken) {
      redirectWithError(res, 'provider', returnTo, provider.id);
      return;
    }

    const identity = await provider.identity(accessToken);
    if (!identity.email) {
      redirectWithError(res, 'no_email', returnTo, provider.id);
      return;
    }
    if (!identity.emailVerified) {
      redirectWithError(res, 'email_unverified', returnTo, provider.id);
      return;
    }

    const user = await findOrCreateSocialUser(identity);
    if (await isUserBlocked(user.id)) {
      redirectWithError(res, 'blocked', returnTo, provider.id);
      return;
    }

    const loginCode = await createSocialLoginCode(user.id);
    finish(res, returnTo, { code: loginCode, provider: provider.id });
  } catch (error) {
    console.error(
      '[social] sign-in failed:',
      error instanceof Error ? error.message : error,
    );
    redirectWithError(res, 'provider', returnTo, provider.id);
  }
}

export async function exchangeSocialCode(req: Request, res: Response): Promise<void> {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code || code.length > 200) {
    res.status(400).json({ error: 'code is required.' });
    return;
  }

  const userId = await consumeSocialLoginCode(code);
  if (!userId) {
    res.status(401).json({ error: 'Invalid or expired sign-in code.' });
    return;
  }

  const user = await findPublicUser(userId);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired sign-in code.' });
    return;
  }
  if (await isUserBlocked(userId)) {
    res.status(403).json({ error: 'Account is blocked.' });
    return;
  }

  const session = await createSession(userId, sessionContext(req));
  await recordAudit({ actorId: userId, action: 'social_login' }, req);
  res.json(accessTokenResponse(user, session.id, session.refreshToken));
}
