import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { config } from './config';

const IV_BYTES = 12;
const TAG_BYTES = 16;
const key = createHash('sha256').update(config.dataEncryptionKey).digest();

/** AES-256-GCM: secrecy for TOTP secrets plus a tamper check. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

export function decryptSecret(payload: string): string {
  const raw = Buffer.from(payload, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES));
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString(
    'utf8',
  );
}

/** Recovery codes are short, so they are keyed hashes rather than plain SHA-256. */
export function hashRecoveryCode(code: string): string {
  return createHmac('sha256', key).update(code.trim().toLowerCase()).digest('hex');
}
