import pool from './db';

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Expired rows are kept for a short while so replays are still rejected with a
 * proper error instead of "not found", then removed to keep the tables small.
 */
export async function cleanupExpired(): Promise<void> {
  try {
    await pool.query(
      `DELETE FROM sessions
        WHERE "expiresAt" < now() - interval '7 days'
           OR ("revokedAt" IS NOT NULL AND "revokedAt" < now() - interval '7 days')`,
    );
    await pool.query(`DELETE FROM auth_tokens WHERE "expiresAt" < now() - interval '7 days'`);
    await pool.query(`DELETE FROM oauth_codes WHERE "expiresAt" < now() - interval '1 day'`);
    await pool.query(`DELETE FROM login_tickets WHERE "expiresAt" < now() - interval '1 day'`);
    await pool.query(
      `DELETE FROM rate_limit_buckets WHERE "windowStart" < now() - interval '1 day'`,
    );
    await pool.query(`DELETE FROM client_tokens WHERE "expiresAt" < now() - interval '1 day'`);
    await pool.query(
      `DELETE FROM social_login_codes WHERE "expiresAt" < now() - interval '1 day'`,
    );
    await pool.query(
      `DELETE FROM consent_tickets WHERE "expiresAt" < now() - interval '1 day'`,
    );
  } catch (error) {
    console.error('[maintenance] Cleanup failed:', error instanceof Error ? error.message : error);
  }
}

export function startMaintenance(): void {
  void cleanupExpired();

  // unref() so the timer never keeps the process alive on its own.
  const timer = setInterval(() => {
    void cleanupExpired();
  }, CLEANUP_INTERVAL_MS);
  timer.unref();
}
