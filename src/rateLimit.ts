import { NextFunction, Request, Response } from 'express';
import { config } from './config';
import pool from './db';

interface Bucket {
  count: number;
  resetAt: number;
}

interface Decision {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  /** Key namespace, so different limiters never share counters. */
  scope: string;
  windowMs: number;
  max: number;
  key: (req: Request) => string;
}

const memoryBuckets = new Map<string, Bucket>();
const CLEANUP_INTERVAL_MS = 60_000;

// Bounds memory when many keys are seen; unref() so it never holds the process open.
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of memoryBuckets) {
    if (bucket.resetAt <= now) {
      memoryBuckets.delete(key);
    }
  }
}, CLEANUP_INTERVAL_MS);
cleanup.unref();

function hitMemory(key: string, windowMs: number): Decision {
  const now = Date.now();
  let bucket = memoryBuckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    memoryBuckets.set(key, bucket);
  }

  bucket.count += 1;
  return { count: bucket.count, resetAt: bucket.resetAt };
}

/**
 * Fixed window stored in the database, so every API instance counts the same
 * attempts. The upsert is atomic: concurrent requests cannot both read a stale
 * counter.
 */
async function hitPostgres(key: string, windowMs: number): Promise<Decision> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  const result = await pool.query<{ count: number; windowStart: Date; currentTime: Date }>(
    `INSERT INTO rate_limit_buckets AS bucket (key, "windowStart", count)
     VALUES ($1, now(), 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE
         WHEN bucket."windowStart" <= now() - make_interval(secs => $2::double precision) THEN 1
         ELSE bucket.count + 1
       END,
       "windowStart" = CASE
         WHEN bucket."windowStart" <= now() - make_interval(secs => $2::double precision) THEN now()
         ELSE bucket."windowStart"
       END
     RETURNING count, "windowStart", now() AS "currentTime"`,
    [key, windowSeconds],
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error('rate limit upsert returned no row');
  }

  return { count: row.count, resetAt: row.windowStart.getTime() + windowMs };
}

/**
 * Fixed-window limiter. Counters are shared through PostgreSQL by default, so a
 * fleet of instances charges one budget; `RATE_LIMIT_STORE=memory` keeps them in
 * the process, which is only correct for a single instance.
 */
export function rateLimit({ scope, windowMs, max, key }: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const bucketKey = `${scope}:${key(req)}`;

    let decision: Decision;
    try {
      decision =
        config.rateLimitStore === 'memory'
          ? hitMemory(bucketKey, windowMs)
          : await hitPostgres(bucketKey, windowMs);
    } catch (error) {
      // Fail open: a limiter store outage must not take the whole API down.
      console.error(
        '[rate-limit] store failure, allowing the request:',
        error instanceof Error ? error.message : error,
      );
      next();
      return;
    }

    if (decision.count > max) {
      const retryAfter = Math.max(1, Math.ceil((decision.resetAt - Date.now()) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: 'Too many attempts. Try again later.' });
      return;
    }

    next();
  };
}
