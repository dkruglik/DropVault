import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { loadDbConfig } from './src/config/index.js';

// Commands that never open a connection run without secrets (`prisma generate` in postinstall).
const OFFLINE = new Set(['generate', 'validate', 'format', 'version', '--version', '-v', '--help', '-h']);

function needsDatabase(argv: readonly string[]): boolean {
  const command = argv.slice(2).find((arg) => !arg.startsWith('--') || arg === '--version' || arg === '--help');
  return command !== undefined && !OFFLINE.has(command);
}

function databaseUrl(): string {
  const { database: d } = loadDbConfig();
  const auth = `${encodeURIComponent(d.user)}:${encodeURIComponent(d.password)}`;
  return `postgresql://${auth}@${d.host}:${d.port}/${encodeURIComponent(d.name)}`;
}

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: { path: path.join('prisma', 'migrations') },
  ...(needsDatabase(process.argv) ? { datasource: { url: databaseUrl() } } : {}),
});
