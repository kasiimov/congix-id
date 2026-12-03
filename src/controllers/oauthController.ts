import { Request, Response } from 'express';
import { config } from '../config';
import { createSession, findRefreshSession, rotateSession } from '../sessions';
import { sessionContext } from '../requestContext';
import { signAccessToken } from '../tokens';
import { findPublicUser, isUserBlocked, PublicUser } from '../users';
import { signIdToken } from '../oidc';
import { consumeCode, findClient, issueCode, matchesHash, verifyPkce } from '../oauth';

function readParam(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function oauthError(res: Response, status: number, error: string, description?: string): void {
  res.status(status).json({
    error,
    ...(description ? { error_description: description } : {}),
  });
}

function tokenPayload(
  user: PublicUser,
  sessionId: string,
  refreshToken: string,
  clientId: string,
  scopes: string[],
) {
  const body: Record<string, unknown> = {
    access_token: signAccessToken(user, sessionId),
    token_type: 'Bearer',
    expires_in: config.accessTokenTtlSeconds,
    refresh_token: refreshToken,
    scope: scopes.join(' '),
  };

  if (scopes.includes('openid')) {
    body.id_token = signIdToken(user, clientId, scopes);
  }

  return body;
}

export async function authorize(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const clientId = readParam(req.query.client_id);
  const redirectUri = readParam(req.query.redirect_uri);
  const state = readParam(req.query.state);

  if (!clientId || !redirectUri) {
    oauthError(res, 400, 'invalid_request', 'client_id and redirect_uri are required.');
    return;
  }

  const client = await findClient(clientId);
  if (!client) {
    oauthError(res, 400, 'invalid_client');
    return;
  }
  if (!client.redirectUris.includes(redirectUri)) {
    oauthError(res, 400, 'invalid_request', 'redirect_uri is not registered.');
    return;
  }

  // Past this point the redirect URI is trusted, so errors go back to the client.
  const redirectWithError = (error: string, description: string): void => {
    const url = new URL(redirectUri);
    url.searchParams.set('error', error);
    url.searchParams.set('error_description', description);
    if (state) {
      url.searchParams.set('state', state);
    }
    res.redirect(302, url.toString());
  };

  if (readParam(req.query.response_type) !== 'code') {
    redirectWithError('unsupported_response_type', 'Only response_type=code is supported.');
    return;
  }

  const codeChallenge = readParam(req.query.code_challenge);
  if (!codeChallenge || readParam(req.query.code_challenge_method) !== 'S256') {
    redirectWithError('invalid_request', 'PKCE with code_challenge_method=S256 is required.');
    return;
  }

  const requested = readParam(req.query.scope)?.split(' ').filter(Boolean) ?? [...client.scopes];
  const notAllowed = requested.filter((scope) => !client.scopes.includes(scope));
  if (notAllowed.length > 0) {
    redirectWithError('invalid_scope', `Scopes not allowed: ${notAllowed.join(', ')}.`);
    return;
  }

  const code = await issueCode({
    clientId: client.clientId,
    userId: req.user.userId,
    redirectUri,
    codeChallenge,
    scopes: requested,
  });

  const url = new URL(redirectUri);
  url.searchParams.set('code', code);
  if (state) {
    url.searchParams.set('state', state);
  }
  res.redirect(302, url.toString());
}

export async function token(req: Request, res: Response): Promise<void> {
  const body: Record<string, unknown> = req.body ?? {};
  const grantType = readParam(body.grant_type);

  if (grantType === 'authorization_code') {
    const clientId = readParam(body.client_id);
    const code = readParam(body.code);
    const redirectUri = readParam(body.redirect_uri);
    const verifier = readParam(body.code_verifier);

    if (!clientId || !code || !redirectUri) {
      oauthError(res, 400, 'invalid_request', 'client_id, code and redirect_uri are required.');
      return;
    }
    if (!verifier) {
      oauthError(res, 400, 'invalid_request', 'code_verifier is required.');
      return;
    }

    const client = await findClient(clientId);
    if (!client) {
      oauthError(res, 400, 'invalid_client');
      return;
    }
    if (client.secretHash) {
      const provided = readParam(body.client_secret);
      if (!provided || !matchesHash(provided, client.secretHash)) {
        oauthError(res, 401, 'invalid_client');
        return;
      }
    }

    const consumed = await consumeCode(code);
    if (
      !consumed ||
      consumed.clientId !== client.clientId ||
      consumed.redirectUri !== redirectUri ||
      !verifyPkce(verifier, consumed.codeChallenge)
    ) {
      oauthError(res, 400, 'invalid_grant');
      return;
    }

    const user = await findPublicUser(consumed.userId);
    if (!user || (await isUserBlocked(user.id))) {
      oauthError(res, 400, 'invalid_grant');
      return;
    }

    const session = await createSession(user.id, sessionContext(req), client.clientId);
    res.json(tokenPayload(user, session.id, session.refreshToken, client.clientId, consumed.scopes));
    return;
  }

  if (grantType === 'refresh_token') {
    const clientId = readParam(body.client_id);
    const refreshToken = readParam(body.refresh_token);
    if (!clientId || !refreshToken) {
      oauthError(res, 400, 'invalid_request', 'client_id and refresh_token are required.');
      return;
    }

    const client = await findClient(clientId);
    if (!client) {
      oauthError(res, 400, 'invalid_client');
      return;
    }
    if (client.secretHash) {
      const provided = readParam(body.client_secret);
      if (!provided || !matchesHash(provided, client.secretHash)) {
        oauthError(res, 401, 'invalid_client');
        return;
      }
    }

    // Checked before rotating: a token presented for another client must not
    // burn the legitimate client's refresh token.
    const existing = await findRefreshSession(refreshToken);
    if (!existing || existing.oauthClientId !== client.clientId) {
      oauthError(res, 400, 'invalid_grant');
      return;
    }

    const rotated = await rotateSession(refreshToken, sessionContext(req));
    if (!rotated) {
      oauthError(res, 400, 'invalid_grant');
      return;
    }

    const user = await findPublicUser(rotated.userId);
    if (!user || (await isUserBlocked(user.id))) {
      oauthError(res, 400, 'invalid_grant');
      return;
    }

    res.json(
      tokenPayload(user, rotated.session.id, rotated.session.refreshToken, client.clientId, client.scopes),
    );
    return;
  }

  oauthError(res, 400, 'unsupported_grant_type');
}

export async function userinfo(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const user = await findPublicUser(req.user.userId);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  res.json({
    sub: user.id,
    email: user.email,
    email_verified: user.emailVerified,
    name: user.name,
    role: user.role,
    scopes: req.user.scopes,
  });
}
