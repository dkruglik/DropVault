import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.js';
import { loadDbConfig, type DbConfig } from '../../config/index.js';

export { PrismaClient };

/** Builds a PrismaClient on the `pg` driver adapter from the typed database config. */
export function createPrismaClient(config: DbConfig = loadDbConfig()): PrismaClient {
  const { host, port, name, user, password } = config.database;
  const adapter = new PrismaPg({ host, port, database: name, user, password });
  return new PrismaClient({ adapter });
}

/** The client handed to an interactive transaction callback. */
export type DbTransaction = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
