import { createApp } from './app';
import { config } from './config';
import pool from './db';
import { startMaintenance } from './maintenance';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`[api] Congix ID API listening on port ${config.port}`);
});

startMaintenance();

let isShuttingDown = false;

function shutdown(signal: NodeJS.Signals): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`[api] ${signal} received, shutting down`);

  const forceExit = setTimeout(() => {
    console.error('[api] Shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close((closeError) => {
    void (async () => {
      await pool.end();
      if (closeError) {
        console.error('[api] Error while closing the HTTP server:', closeError);
        process.exit(1);
      }
      console.log('[api] Shutdown complete');
      process.exit(0);
    })();
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
