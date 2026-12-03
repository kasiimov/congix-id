const { readFileSync } = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { Pool } = require('pg');

dotenv.config();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is not set. Add it to .env first.');
  process.exit(1);
}

function describeError(error) {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const parts = [error.code, error.message].filter(Boolean);
  if (Array.isArray(error.errors)) {
    for (const inner of error.errors) {
      if (inner instanceof Error) {
        parts.push(inner.message);
      }
    }
  }
  return parts.length > 0 ? parts.join(' ') : error.name;
}

const schemaPath = path.join(__dirname, '..', 'db', 'schema.sql');
const pool = new Pool({ connectionString: databaseUrl });

async function main() {
  await pool.query(readFileSync(schemaPath, 'utf8'));
  console.log('Database schema is up to date.');
}

main()
  .catch((error) => {
    console.error('Failed to initialize the database:', describeError(error));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
