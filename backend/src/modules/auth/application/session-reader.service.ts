import type { Clock } from '../../../shared/clock/index.js';
import { hashSessionToken } from '../domain/session-token.js';
import type { AuthenticatedUser, SessionReader, SessionRepository } from './ports.js';

export class SessionReaderService implements SessionReader {
  constructor(
    private readonly sessions: SessionRepository,
    private readonly clock: Clock,
  ) {}

  async read(token: string | undefined): Promise<AuthenticatedUser | null> {
    if (token === undefined || token === '') return null;
    return this.sessions.findActive(hashSessionToken(token), this.clock.now());
  }
}
