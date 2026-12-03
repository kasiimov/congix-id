import pool from './db';

export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
  emailVerified: boolean;
}

/** Columns safe to return: never the password hash. */
export const USER_FIELDS = 'id, email, name, role, ("emailVerifiedAt" IS NOT NULL) AS "emailVerified"';

export function toPublicUser(user: PublicUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: user.emailVerified,
  };
}

export async function findPublicUser(userId: string): Promise<PublicUser | undefined> {
  const result = await pool.query<PublicUser>(`SELECT ${USER_FIELDS} FROM users WHERE id = $1`, [
    userId,
  ]);
  return result.rows[0];
}

export async function findUserByEmail(email: string): Promise<PublicUser | undefined> {
  const result = await pool.query<PublicUser>(`SELECT ${USER_FIELDS} FROM users WHERE email = $1`, [
    email,
  ]);
  return result.rows[0];
}

export async function isUserBlocked(userId: string): Promise<boolean> {
  const result = await pool.query<{ blocked: boolean }>(
    'SELECT ("blockedAt" IS NOT NULL) AS blocked FROM users WHERE id = $1',
    [userId],
  );
  return result.rows[0]?.blocked ?? false;
}
