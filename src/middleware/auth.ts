import { NextFunction, Request, Response } from 'express';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { config } from '../config';
import { isSessionActive } from '../sessions';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
  sessionId: string;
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

  // A signed token is not enough: the session behind it must still be alive, so
  // that logging out a device takes effect immediately.
  if (!isAccessTokenPayload(payload) || !(await isSessionActive(payload.sid, payload.userId))) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }

  req.user = {
    userId: payload.userId,
    email: payload.email,
    role: payload.role,
    sessionId: payload.sid,
  };
  next();
}
