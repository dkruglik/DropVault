import type { SessionRepository } from './ports.js';

export class LogoutService {
  constructor(private readonly sessions: SessionRepository) {}

  /** Revokes this session at once (rule 41). */
  async logout(sessionId: string): Promise<void> {
    await this.sessions.deleteOne(sessionId);
  }
}
