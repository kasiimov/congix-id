import { Request } from 'express';
import { SessionContext } from './sessions';

export function sessionContext(req: Request): SessionContext {
  return { userAgent: req.get('user-agent') ?? null, ip: req.ip ?? null };
}
