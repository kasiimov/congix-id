import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { config } from './config';
import { scopesForRole } from './scopes';
import { PublicUser } from './users';

const TWO_FACTOR_TICKET_TTL = '5m';

export function signAccessToken(user: PublicUser, sessionId: string): string {
  return jwt.sign(
    {
      userId: user.id,
      email: user.email,
      role: user.role,
      sid: sessionId,
      // Informational for downstream services; this API always re-reads the
      // role from the database before authorising anything.
      scopes: scopesForRole(user.role),
    },
    config.jwtSecret,
    { expiresIn: config.accessTokenTtl as SignOptions['expiresIn'] },
  );
}

export interface TokenResponse {
  token: string;
  refreshToken: string;
  expiresIn: string;
  user: PublicUser;
  scopes: string[];
}

export function accessTokenResponse(
  user: PublicUser,
  sessionId: string,
  refreshToken: string,
): TokenResponse {
  return {
    token: signAccessToken(user, sessionId),
    refreshToken,
    expiresIn: config.accessTokenTtl,
    user,
    scopes: scopesForRole(user.role),
  };
}

/** Proves the password step only; it cannot be used as an access token. */
export function signTwoFactorTicket(userId: string): string {
  return jwt.sign({ purpose: '2fa', userId }, config.jwtSecret, {
    expiresIn: TWO_FACTOR_TICKET_TTL,
  });
}

export function readTwoFactorTicket(ticket: string): string | null {
  try {
    const payload: string | JwtPayload = jwt.verify(ticket, config.jwtSecret);
    if (
      typeof payload === 'object' &&
      payload !== null &&
      payload.purpose === '2fa' &&
      typeof payload.userId === 'string'
    ) {
      return payload.userId;
    }
    return null;
  } catch {
    return null;
  }
}
