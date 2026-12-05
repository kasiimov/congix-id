/* ============================================================
   CONGIX ID — данные Congix Code

   congix-code.uz — статический сайт на Netlify, поэтому и учётная запись,
   и учебные данные ученика живут здесь. На ученика — один снимок состояния
   (code_state.data) и тариф в users."codePlan".

   Снимок — обычный JSON: прогресс, тесты, задачи с черновиками, проекты.
   Клиент объединяет его с копией на устройстве (js/sync-merge.js) и
   присылает целиком. revision защищает от записи поверх более новой версии,
   пришедшей с другого устройства: клиент получает 409 с актуальным снимком
   и повторяет объединение.
   ============================================================ */

import { Request, Response } from 'express';
import pool from '../db';

/** Предел снимка: проекты ученика целиком, с запасом под служебные поля. */
const MAX_STATE_BYTES = 3 * 1024 * 1024;

interface CodePlan {
  pro?: boolean;
  proUntil?: number | null;
  courses?: boolean;
  aiUntil?: number | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readState(userId: string): Promise<{ data: unknown; revision: number }> {
  const result = await pool.query<{ data: unknown; revision: string }>(
    'SELECT data, revision FROM code_state WHERE "userId" = $1',
    [userId],
  );
  const row = result.rows[0];
  return row ? { data: row.data, revision: Number(row.revision) } : { data: {}, revision: 0 };
}

/** Тариф Congix Code и дата регистрации (от неё считается пробный период). */
export async function getCodePlan(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const result = await pool.query<{ codePlan: CodePlan | null; createdAt: Date }>(
    'SELECT "codePlan", "createdAt" FROM users WHERE id = $1',
    [req.user.userId],
  );
  const row = result.rows[0];
  if (!row) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    plan: row.codePlan ?? {},
    createdAt: row.createdAt.getTime(),
  });
}

/** Снимок учебных данных; пустой, если ученик ещё ничего не сохранял. */
export async function getCodeState(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const state = await readState(req.user.userId);
  res.setHeader('Cache-Control', 'no-store');
  res.json(state);
}

/**
 * Сохранить снимок. revision — версия, которую клиент прочитал и объединил;
 * 0 значит «в облаке ещё ничего нет». Несовпадение — 409 с актуальной
 * версией, чтобы клиент слил её со своей и попробовал снова.
 */
export async function putCodeState(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const data = (req.body as { data?: unknown } | undefined)?.data;
  const revision = (req.body as { revision?: unknown } | undefined)?.revision;
  if (!isPlainObject(data)) {
    res.status(400).json({ error: 'data must be an object.' });
    return;
  }
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) {
    res.status(400).json({ error: 'revision must be a non-negative integer.' });
    return;
  }

  const bytes = Buffer.byteLength(JSON.stringify(data), 'utf8');
  if (bytes > MAX_STATE_BYTES) {
    res.status(413).json({ error: 'Learning data is too large.' });
    return;
  }

  const userId = req.user.userId;

  const updated = await pool.query<{ revision: string }>(
    `UPDATE code_state
        SET data = $2::jsonb, revision = revision + 1, "updatedAt" = now()
      WHERE "userId" = $1 AND revision = $3
      RETURNING revision`,
    [userId, JSON.stringify(data), revision],
  );
  if (updated.rows[0]) {
    res.json({ revision: Number(updated.rows[0].revision) });
    return;
  }

  if (revision === 0) {
    const inserted = await pool.query<{ revision: string }>(
      `INSERT INTO code_state ("userId", data) VALUES ($1, $2::jsonb)
       ON CONFLICT ("userId") DO NOTHING
       RETURNING revision`,
      [userId, JSON.stringify(data)],
    );
    if (inserted.rows[0]) {
      res.json({ revision: Number(inserted.rows[0].revision) });
      return;
    }
  }

  const current = await readState(userId);
  res.status(409).json({ error: 'Revision conflict.', ...current });
}

/** Удалить учебные данные в облаке; учётная запись и вход остаются. */
export async function deleteCodeState(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  await pool.query('DELETE FROM code_state WHERE "userId" = $1', [req.user.userId]);
  res.status(204).end();
}
