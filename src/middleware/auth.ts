import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { config } from '../config';
import { getActiveSession } from '../sessions';
import { scopesForRole } from '../scopes';
import { findClient, isClientTokenActive } from '../oauth';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
  sessionId: string;
  scopes: string[];
}

export interface AuthClient {
  clientId: string;
  scopes: string[];
}

interface AccessTokenPayload extends JwtPayload {
  userId: string;
  email: string;
  role: string;
  sid: string;
}

interface ClientTokenPayload extends JwtPayload {
  typ: 'client';
  clientId: string;
  scopes: unknown;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      oauthClient?: AuthClient;
    }
  }
}

function readBearer(req: Request): string | null {
  const [scheme, token] = (req.header('authorization') ?? '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

function verifyToken(token: string): JwtPayload | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    return typeof payload === 'object' && payload !== null ? payload : null;
  } catch {
    return null;
  }
}

function isAccessTokenPayload(payload: JwtPayload): payload is AccessTokenPayload {
  return (
    typeof payload.userId === 'string' &&
    typeof payload.email === 'string' &&
    typeof payload.role === 'string' &&
    typeof payload.sid === 'string'
  );
}

function isClientTokenPayload(payload: JwtPayload): payload is ClientTokenPayload {
  return payload.typ === 'client' && typeof payload.clientId === 'string';
}

/**
 * A signed token is not enough: the session behind it must still be alive, so
 * that logging out a device takes effect immediately. The role also comes from
 * the database, never from the token.
 */
async function authenticateUser(payload: JwtPayload): Promise<AuthUser | null> {
  if (!isAccessTokenPayload(payload)) {
    return null;
  }

  const session = await getActiveSession(payload.sid, payload.userId);
  if (!session) {
    return null;
  }

  return {
    userId: payload.userId,
    email: session.email,
    role: session.role,
    sessionId: payload.sid,
    scopes: scopesForRole(session.role),
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const payload = verifyToken(token);
  const user = payload ? await authenticateUser(payload) : null;
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  req.user = user;
  next();
}

export async function optionalAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authorization = req.header('authorization');
  if (!authorization) {
    next();
    return;
  }

  const token = readBearer(req);
  const payload = token ? verifyToken(token) : null;
  const user = payload ? await authenticateUser(payload) : null;
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  req.user = user;
  next();
}

/**
 * Accepts a user access token or a client_credentials token. Only endpoints
 * that make sense for a machine (userinfo) use this; user endpoints stay on
 * requireAuth, which rejects client tokens.
 */
export async function requireUserOrClient(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  if (isClientTokenPayload(payload)) {
    // The client must still exist, so deleting it revokes its machine tokens.
    const client = await findClient(payload.clientId);
    if (!client) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
    // Stored tokens can be revoked by an admin, so the row must still be live.
    if (typeof payload.jti !== 'string' || !(await isClientTokenActive(payload.jti, client.clientId))) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }

    req.oauthClient = {
      clientId: client.clientId,
      scopes: Array.isArray(payload.scopes)
        ? payload.scopes.filter((scope): scope is string => typeof scope === 'string')
        : [],
    };
    next();
    return;
  }

  const user = await authenticateUser(payload);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  req.user = user;
  next();
}

export function requireScope(scope: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const scopes = req.user?.scopes ?? req.oauthClient?.scopes ?? [];
    if (!req.user && !req.oauthClient) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!scopes.includes(scope)) {
      res.status(403).json({ error: `Missing required scope: ${scope}.` });
      return;
    }
    next();
  };
}
