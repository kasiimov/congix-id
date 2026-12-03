import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import authRoutes from './routes/authRoutes';
import adminRoutes from './routes/adminRoutes';
import { checkDatabase } from './db';
import { config } from './config';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy !== null) {
    // Needed behind a proxy, otherwise every client looks like the proxy IP.
    app.set('trust proxy', config.trustProxy);
  }
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.json({ message: 'Congix ID API is running' });
  });

  app.get('/health', async (_req, res) => {
    const database = await checkDatabase();
    res.status(database ? 200 : 503).json({
      status: database ? 'ok' : 'degraded',
      database,
      uptime: Math.round(process.uptime()),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: 'Invalid JSON body.' });
      return;
    }

    console.error('[api] Unhandled error:', error);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
