import { Request, Response } from 'express';
import pool from '../db';
import { recordAudit } from '../audit';
import { revokeAllSessions } from '../sessions';
import { parseOAuthClientInput, parsePagination, parseRoleInput, parseUuid } from '../validation';
import { createOAuthClient, findClient, revokeClientTokens } from '../oauth';

const ADMIN_USER_FIELDS = `id, email, name, role, ("emailVerifiedAt" IS NOT NULL) AS "emailVerified",
  ("totpEnabledAt" IS NOT NULL) AS "twoFactorEnabled", "blockedAt", "createdAt"`;

function requireActor(req: Request): string {
  return req.user!.userId;
}

function searchPattern(query: unknown): string | null {
  return typeof query === 'string' && query.trim() !== '' ? `%${query.trim().toLowerCase()}%` : null;
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const { limit, offset } = parsePagination(req.query);
  const pattern = searchPattern(req.query.q);

  const filter = pattern ? 'WHERE lower(email) LIKE $1 OR lower(coalesce(name, \'\')) LIKE $1' : '';
  const params: unknown[] = pattern ? [pattern] : [];

  const users = await pool.query(
    `SELECT ${ADMIN_USER_FIELDS} FROM users ${filter}
      ORDER BY "createdAt" DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  const total = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM users ${filter}`,
    params,
  );

  res.json({
    users: users.rows,
    total: Number(total.rows[0]?.count ?? 0),
    limit,
    offset,
  });
}

export async function updateUserRole(req: Request, res: Response): Promise<void> {
  const userId = parseUuid(req.params.id);
  if (!userId) {
    res.status(400).json({ error: 'Invalid user id.' });
    return;
  }

  const parsed = parseRoleInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  if (userId === requireActor(req)) {
    res.status(400).json({ error: 'You cannot change your own role.' });
    return;
  }

  const result = await pool.query(
    'UPDATE users SET role = $1, "updatedAt" = now() WHERE id = $2 RETURNING id',
    [parsed.value.role, userId],
  );
  if (result.rowCount !== 1) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  await recordAudit({ actorId: requireActor(req), action: 'role_changed', targetId: userId }, req);
  res.json({ message: 'Role updated.', role: parsed.value.role });
}

async function setBlocked(req: Request, res: Response, blocked: boolean): Promise<void> {
  const userId = parseUuid(req.params.id);
  if (!userId) {
    res.status(400).json({ error: 'Invalid user id.' });
    return;
  }

  if (userId === requireActor(req)) {
    res.status(400).json({ error: 'You cannot block your own account.' });
    return;
  }

  const result = blocked
    ? await pool.query(
        `UPDATE users SET "blockedAt" = COALESCE("blockedAt", now()), "updatedAt" = now()
          WHERE id = $1 RETURNING id`,
        [userId],
      )
    : await pool.query(
        'UPDATE users SET "blockedAt" = NULL, "updatedAt" = now() WHERE id = $1 RETURNING id',
        [userId],
      );

  if (result.rowCount !== 1) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (blocked) {
    // A blocked account must be signed out everywhere at once.
    await revokeAllSessions(userId);
  }

  await recordAudit(
    { actorId: requireActor(req), action: blocked ? 'user_blocked' : 'user_unblocked', targetId: userId },
    req,
  );
  res.json({ message: blocked ? 'User blocked.' : 'User unblocked.', blocked });
}

export function blockUser(req: Request, res: Response): Promise<void> {
  return setBlocked(req, res, true);
}

export function unblockUser(req: Request, res: Response): Promise<void> {
  return setBlocked(req, res, false);
}

export async function registerOAuthClient(req: Request, res: Response): Promise<void> {
  const parsed = parseOAuthClientInput(req.body);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }

  const created = await createOAuthClient(parsed.value);
  await recordAudit({ actorId: requireActor(req), action: 'oauth_client_created' }, req);

  res.status(201).json({
    clientId: created.clientId,
    // Shown once: only the hash is stored.
    clientSecret: created.clientSecret,
    isPublic: parsed.value.isPublic,
    redirectUris: parsed.value.redirectUris,
    scopes: parsed.value.scopes,
  });
}

export async function revokeOAuthClientTokens(req: Request, res: Response): Promise<void> {
  const clientId = typeof req.params.clientId === 'string' ? req.params.clientId : '';
  if (!clientId) {
    res.status(400).json({ error: 'clientId is required.' });
    return;
  }

  const client = await findClient(clientId);
  if (!client) {
    res.status(404).json({ error: 'OAuth client not found.' });
    return;
  }

  const revoked = await revokeClientTokens(client.clientId);
  await recordAudit({ actorId: requireActor(req), action: 'oauth_client_tokens_revoked' }, req);
  res.json({ revoked });
}

export async function listAuditLog(req: Request, res: Response): Promise<void> {
  const { limit, offset } = parsePagination(req.query);
  const result = await pool.query(
    `SELECT id, "actorId", action, "targetId", ip, "createdAt"
       FROM audit_log
      ORDER BY "createdAt" DESC, id DESC
      LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  res.json({ entries: result.rows, limit, offset });
}
