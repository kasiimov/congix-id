import express, { NextFunction, Request, Response } from 'express';
import { join } from 'node:path';
import cors from 'cors';
import authRoutes from './routes/authRoutes';
import codeRoutes from './routes/codeRoutes';
import adminRoutes from './routes/adminRoutes';
import oauthRoutes from './routes/oauthRoutes';
import { discoveryDocument } from './oidc';
import { checkDatabase } from './db';
import { config } from './config';
import { requestLogging, securityHeaders } from './httpMiddleware';
import { renderMetrics } from './metrics';

const publicDir = join(__dirname, '..', 'public');

// The SPA runs entirely on its own JS: no inline scripts, no third-party origins.
const UI_CSP = [
  "default-src 'self'",
  "base-uri 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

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

  // Congix Code's learning-data snapshots carry a student's projects, so this
  // route gets its own larger JSON limit before the global one applies.
  app.use('/api/code', express.json({ limit: '4mb' }));

  app.use(express.json({ limit: '100kb' }));
  // OAuth token requests may arrive as application/x-www-form-urlencoded.
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.get('/', (_req, res) => {
    res.json({ message: 'Congix ID API is running' });
  });

  // Static assets for the web UI. The pages themselves are the same shell,
  // because routing, including email links, happens in the browser.
  app.use(
    '/app',
    express.static(publicDir, {
      index: false,
      // `/app` itself is the SPA shell below; assets are cached by filename.
      redirect: false,
      maxAge: config.isProduction ? '1h' : 0,
    }),
  );

  const sendUi = (_req: Request, res: Response): void => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', UI_CSP);
    res.sendFile(join(publicDir, 'index.html'));
  };
  app.get(['/app', '/verify-email', '/reset-password'], sendUi);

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
  app.use('/api/code', codeRoutes);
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
