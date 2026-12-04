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

/**
 * Machine token for the client_credentials grant: no user and no session, so
 * it is never accepted on user endpoints. Its role is limited to the scopes
 * granted to the client, and `jti` ties it to a row that can be revoked.
 */
export function signClientToken(clientId: string, scopes: string[], jti: string): string {
  return jwt.sign({ typ: 'client', clientId, scopes, jti }, config.jwtSecret, {
    expiresIn: config.accessTokenTtl as SignOptions['expiresIn'],
  });
}

/** Capability for the HTML consent page: short-lived and single-use. */
export function signConsentTicket(jti: string): string {
  return jwt.sign({ purpose: 'consent', jti }, config.jwtSecret, {
    expiresIn: TWO_FACTOR_TICKET_TTL,
  });
}

export function readConsentTicket(ticket: string): string | null {
  try {
    const payload: string | JwtPayload = jwt.verify(ticket, config.jwtSecret);
    if (
      typeof payload === 'object' &&
      payload !== null &&
      payload.purpose === 'consent' &&
      typeof payload.jti === 'string'
    ) {
      return payload.jti;
    }
    return null;
  } catch {
    return null;
  }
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

export interface TwoFactorTicket {
  userId: string;
  jti: string;
}

/** Proves the password step only; it cannot be used as an access token. */
export function signTwoFactorTicket(userId: string, jti: string): string {
  return jwt.sign({ purpose: '2fa', userId, jti }, config.jwtSecret, {
    expiresIn: TWO_FACTOR_TICKET_TTL,
  });
}

export function readTwoFactorTicket(ticket: string): TwoFactorTicket | null {
  try {
    const payload: string | JwtPayload = jwt.verify(ticket, config.jwtSecret);
    if (
      typeof payload === 'object' &&
      payload !== null &&
      payload.purpose === '2fa' &&
      typeof payload.userId === 'string' &&
      typeof payload.jti === 'string'
    ) {
      return { userId: payload.userId, jti: payload.jti };
    }
    return null;
  } catch {
    return null;
  }
}
