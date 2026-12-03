import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { config } from '../config';
import { getActiveSession } from '../sessions';
import { scopesForRole } from '../scopes';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
  sessionId: string;
  scopes: string[];
}

interface AccessTokenPayload extends JwtPayload {
  userId: string;
  email: string;
  role: string;
  sid: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function isAccessTokenPayload(payload: string | JwtPayload): payload is AccessTokenPayload {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof payload.userId === 'string' &&
    typeof payload.email === 'string' &&
    typeof payload.role === 'string' &&
    typeof payload.sid === 'string'
  );
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const [scheme, token] = (req.header('authorization') ?? '').split(' ');

  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  let payload: string | JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  if (!isAccessTokenPayload(payload)) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  // A signed token is not enough: the session behind it must still be alive, so
  // that logging out a device takes effect immediately. The role also comes from
  // the database, never from the token.
  const session = await getActiveSession(payload.sid, payload.userId);
  if (!session) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  req.user = {
    userId: payload.userId,
    email: session.email,
    role: session.role,
    sessionId: payload.sid,
    scopes: scopesForRole(session.role),
  };
  next();
}

export function requireScope(scope: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!req.user.scopes.includes(scope)) {
      res.status(403).json({ error: `Missing required scope: ${scope}.` });
      return;
    }
    next();
  };
}
