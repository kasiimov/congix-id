import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 12;

/**
 * Compared against when the email is unknown, so "no such user" and "wrong
 * password" take the same time and cannot be told apart by timing.
 */
const UNKNOWN_USER_HASH = bcrypt.hashSync('congix-id-unknown-user', BCRYPT_ROUNDS);

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

/** Spends the same time as a real comparison for an account that does not exist. */
export async function equalizeFailedLogin(password: string): Promise<void> {
  await bcrypt.compare(password, UNKNOWN_USER_HASH);
}
