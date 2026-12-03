import jwt, { JwtPayload, SignOptions } from 'jsonwebtoken';
import { config } from './config';
import { PublicUser } from './users';

const TWO_FACTOR_TICKET_TTL = '5m';

export function signAccessToken(user: PublicUser, sessionId: string): string {
  return jwt.sign(
    { userId: user.id, email: user.email, role: user.role, sid: sessionId },
    config.jwtSecret,
    { expiresIn: config.accessTokenTtl as SignOptions['expiresIn'] },
  );
}

export function accessTokenResponse(
  user: PublicUser,
  sessionId: string,
  refreshToken: string,
): { token: string; refreshToken: string; expiresIn: string; user: PublicUser } {
  return {
    token: signAccessToken(user, sessionId),
    refreshToken,
    expiresIn: config.accessTokenTtl,
    user,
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
