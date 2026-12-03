import { Request, Response } from 'express';
import { config } from '../config';
import { createSession, findRefreshSession, rotateSession } from '../sessions';
import { sessionContext } from '../requestContext';
import { signAccessToken, signClientToken } from '../tokens';
import { findPublicUser, isUserBlocked, PublicUser } from '../users';
import { signIdToken } from '../oidc';
import {
  consumeCode,
  findClient,
  findGrant,
  issueCode,
  matchesHash,
  saveGrant,
  verifyPkce,
} from '../oauth';

function readParam(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** Authorize accepts GET (query) and POST (form body); the body wins. */
function authorizationParam(req: Request, name: string): string | null {
  const body: unknown = req.body;
  if (body && typeof body === 'object' && name in body) {
    const value = readParam((body as Record<string, unknown>)[name]);
    if (value !== null) {
      return value;
    }
  }
  return readParam(req.query[name]);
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

  const clientId = authorizationParam(req, 'client_id');
  const redirectUri = authorizationParam(req, 'redirect_uri');
  const state = authorizationParam(req, 'state');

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
  const redirectWith = (params: Record<string, string>): void => {
    const url = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    if (state) {
      url.searchParams.set('state', state);
    }
    res.redirect(302, url.toString());
  };

  if (authorizationParam(req, 'response_type') !== 'code') {
    redirectWith({
      error: 'unsupported_response_type',
      error_description: 'Only response_type=code is supported.',
    });
    return;
  }

  const codeChallenge = authorizationParam(req, 'code_challenge');
  if (!codeChallenge || authorizationParam(req, 'code_challenge_method') !== 'S256') {
    redirectWith({
      error: 'invalid_request',
      error_description: 'PKCE with code_challenge_method=S256 is required.',
    });
    return;
  }

  const requested =
    authorizationParam(req, 'scope')?.split(' ').filter(Boolean) ?? [...client.scopes];
  const notAllowed = requested.filter((scope) => !client.scopes.includes(scope));
  if (notAllowed.length > 0) {
    redirectWith({
      error: 'invalid_scope',
      error_description: `Scopes not allowed: ${notAllowed.join(', ')}.`,
    });
    return;
  }

  const decision = authorizationParam(req, 'decision');
  const prompt = authorizationParam(req, 'prompt');

  if (decision !== null && decision !== 'allow' && decision !== 'deny') {
    redirectWith({ error: 'invalid_request', error_description: 'decision must be allow or deny.' });
    return;
  }

  if (decision === 'deny') {
    redirectWith({
      error: 'access_denied',
      error_description: 'The user denied the request.',
    });
    return;
  }

  const grant = await findGrant(req.user.userId, client.clientId);
  const missing = requested.filter((scope) => !(grant ?? []).includes(scope));

  if (missing.length > 0 && decision !== 'allow') {
    if (prompt === 'none') {
      redirectWith({
        error: 'consent_required',
        error_description: 'The user has not consented to these scopes.',
      });
      return;
    }

    // A frontend renders its own consent screen and repeats the request with
    // decision=allow or decision=deny.
    res.status(200).json({
      consent_required: true,
      client: { client_id: client.clientId, name: client.name },
      scopes: requested,
    });
    return;
  }

  if (missing.length > 0) {
    await saveGrant(req.user.userId, client.clientId, requested);
  }

  const code = await issueCode({
    clientId: client.clientId,
    userId: req.user.userId,
    redirectUri,
    codeChallenge,
    scopes: requested,
  });

  redirectWith({ code });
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

  if (grantType === 'client_credentials') {
    const clientId = readParam(body.client_id);
    if (!clientId) {
      oauthError(res, 400, 'invalid_request', 'client_id is required.');
      return;
    }

    const client = await findClient(clientId);
    if (!client) {
      oauthError(res, 400, 'invalid_client');
      return;
    }
    if (!client.secretHash) {
      oauthError(res, 400, 'unauthorized_client', 'Public clients cannot use client_credentials.');
      return;
    }

    const provided = readParam(body.client_secret);
    if (!provided || !matchesHash(provided, client.secretHash)) {
      oauthError(res, 401, 'invalid_client');
      return;
    }

    const requested = readParam(body.scope)?.split(' ').filter(Boolean) ?? [...client.scopes];
    const notAllowed = requested.filter((scope) => !client.scopes.includes(scope));
    if (notAllowed.length > 0) {
      oauthError(res, 400, 'invalid_scope', `Scopes not allowed: ${notAllowed.join(', ')}.`);
      return;
    }

    // No refresh token: a machine can simply ask again with its secret.
    res.json({
      access_token: signClientToken(client.clientId, requested),
      token_type: 'Bearer',
      expires_in: config.accessTokenTtlSeconds,
      scope: requested.join(' '),
    });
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
  if (req.oauthClient) {
    res.json({
      sub: req.oauthClient.clientId,
      client_id: req.oauthClient.clientId,
      scopes: req.oauthClient.scopes,
    });
    return;
  }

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
