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

// The SPA reads these codes and shows a localized message.
const RETURN_URL = `${config.appUrl}/app#/social`;

function redirectWithError(res: Response, code: string): void {
  res.redirect(302, `${RETURN_URL}?error=${encodeURIComponent(code)}`);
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

  res.redirect(302, provider.authorizeUrl(signSocialState(provider.id)));
}

export async function socialCallback(req: Request, res: Response): Promise<void> {
  const provider = findSocialProvider(String(req.params.provider ?? ''));
  if (!provider || !provider.enabled) {
    redirectWithError(res, 'provider');
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';

  // The state token is what stops a forged callback from logging somebody in.
  if (!code || readSocialState(state) !== provider.id) {
    redirectWithError(res, 'expired');
    return;
  }

  try {
    const accessToken = await provider.exchange(code);
    if (!accessToken) {
      redirectWithError(res, 'provider');
      return;
    }

    const identity = await provider.identity(accessToken);
    if (!identity.email) {
      redirectWithError(res, 'no_email');
      return;
    }
    if (!identity.emailVerified) {
      redirectWithError(res, 'email_unverified');
      return;
    }

    const user = await findOrCreateSocialUser(identity);
    if (await isUserBlocked(user.id)) {
      redirectWithError(res, 'blocked');
      return;
    }

    const loginCode = await createSocialLoginCode(user.id);
    res.redirect(302, `${RETURN_URL}?code=${encodeURIComponent(loginCode)}`);
  } catch (error) {
    console.error(
      '[social] sign-in failed:',
      error instanceof Error ? error.message : error,
    );
    redirectWithError(res, 'provider');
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
