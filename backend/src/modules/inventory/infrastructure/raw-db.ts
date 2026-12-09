import type { DbTransaction } from '../../../shared/db/prisma-client.js';

/** The raw-SQL surface shared by a transaction and the plain client. */
export type RawDb = Pick<DbTransaction, '$queryRaw' | '$executeRaw'>;
