import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import authRoutes from './routes/authRoutes';
import adminRoutes from './routes/adminRoutes';
import oauthRoutes from './routes/oauthRoutes';
import { discoveryDocument } from './oidc';
import { checkDatabase } from './db';
import { config } from './config';
import { requestLogging, securityHeaders } from './httpMiddleware';
import { renderMetrics } from './metrics';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy !== null) {
    // Needed behind a proxy, otherwise every client looks like the proxy IP.
    app.set('trust proxy', config.trustProxy);
  }

  app.use(securityHeaders);
  app.use(requestLogging);

  // Development without CORS_ORIGINS stays open for a local frontend; production
  // sends no CORS headers unless origins are listed.
  if (config.cors.allowAll) {
    app.use(cors());
  } else if (config.cors.origins.length > 0) {
    app.use(cors({ origin: config.cors.origins }));
  }

  app.use(express.json({ limit: '100kb' }));
  // OAuth token requests may arrive as application/x-www-form-urlencoded.
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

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

  app.get('/metrics', (req, res) => {
    if (config.metricsToken) {
      const provided = req.header('authorization') ?? '';
      if (provided !== `Bearer ${config.metricsToken}`) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
    }
    res.type('text/plain; version=0.0.4').send(renderMetrics());
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/oauth', oauthRoutes);

  app.get('/.well-known/openid-configuration', (_req, res) => {
    res.json(discoveryDocument());
  });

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
