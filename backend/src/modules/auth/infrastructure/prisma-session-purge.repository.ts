import type { DbTransaction } from '../../../shared/db/prisma-client.js';
import type { SessionPurgeRepository } from '../application/ports.js';

/** Bound to the scheduler's transaction, so the purge runs under the job's advisory lock (D47). */
export class PrismaSessionPurgeRepository implements SessionPurgeRepository {
  constructor(private readonly tx: DbTransaction) {}

  purgeExpiredBatch(now: Date, limit: number): Promise<number> {
    return this.tx.$executeRaw`
      DELETE FROM sessions WHERE token_hash IN (
        SELECT token_hash FROM sessions WHERE expires_at <= ${now} ORDER BY expires_at LIMIT ${limit}
      )`;
  }
}
