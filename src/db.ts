import { Pool } from 'pg';
import { config } from './config';

const pool = new Pool({ connectionString: config.databaseUrl });

pool.on('error', (error) => {
  console.error('[db] Unexpected idle client error:', error.message);
});

export async function checkDatabase(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch (error) {
    console.error('[db] Health check failed:', error instanceof Error ? error.message : error);
    return false;
  }
}

export default pool;
