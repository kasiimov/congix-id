import { Request } from 'express';
import pool from './db';

export interface AuditEvent {
  actorId?: string | null;
  action: string;
  targetId?: string | null;
}

/**
 * Audit writes never fail the request: a lost line is worse than nothing, but a
 * broken log table must not break sign-in.
 */
export async function recordAudit(event: AuditEvent, req: Request): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_log ("actorId", action, "targetId", ip, "userAgent")
       VALUES ($1, $2, $3, $4, $5)`,
      [
        event.actorId ?? null,
        event.action,
        event.targetId ?? null,
        req.ip ?? null,
        (req.get('user-agent') ?? '').slice(0, 300) || null,
      ],
    );
  } catch (error) {
    console.error('[audit] Failed to record', event.action, error instanceof Error ? error.message : error);
  }
}
