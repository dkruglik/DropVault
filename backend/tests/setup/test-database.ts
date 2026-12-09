import pg from 'pg';
import { loadDbConfig } from '../../src/config/index.js';

/** The integration project never touches the live `dropvault` database (demo data). */
export const TEST_DATABASE_NAME = 'dropvault_test';

/** Creates the test database when missing, connecting to the maintenance `postgres` database. */
export async function ensureTestDatabase(env: Record<string, string | undefined>): Promise<void> {
  const { database: d } = loadDbConfig({ ...process.env, ...env, DATABASE_NAME: TEST_DATABASE_NAME });
  const client = new pg.Client({ host: d.host, port: d.port, user: d.user, password: d.password, database: 'postgres' });
  await client.connect();
  try {
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [d.name]);
    // d.name is the fixed constant above; identifiers cannot be bound parameters.
    if (found.rowCount === 0) await client.query(`CREATE DATABASE "${TEST_DATABASE_NAME}"`);
  } finally {
    await client.end();
  }
}
