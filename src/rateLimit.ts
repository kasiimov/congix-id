import { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const CLEANUP_INTERVAL_MS = 60_000;

// Bounds memory when many keys are seen; unref() so it never holds the process open.
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}, CLEANUP_INTERVAL_MS);
cleanup.unref();

export interface RateLimitOptions {
  /** Key namespace, so different limiters never share counters. */
  scope: string;
  windowMs: number;
  max: number;
  key: (req: Request) => string;
}

/**
 * Fixed-window limiter backed by memory. Good enough for a single instance and
 * brute-force protection; swap the map for Redis when the API is scaled out.
 */
export function rateLimit({ scope, windowMs, max, key }: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const bucketKey = `${scope}:${key(req)}`;
    let bucket = buckets.get(bucketKey);

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(bucketKey, bucket);
    }

    bucket.count += 1;

    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({ error: 'Too many attempts. Try again later.' });
      return;
    }

    next();
  };
}
