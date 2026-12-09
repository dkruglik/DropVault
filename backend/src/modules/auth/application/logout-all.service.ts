import type { SessionRepository } from './ports.js';

export class LogoutAllService {
  constructor(private readonly sessions: SessionRepository) {}

  /** Revokes every session of the player, this one included; returns how many were removed. */
  async logoutAll(playerId: string): Promise<number> {
    return this.sessions.deleteAllForPlayer(playerId);
  }
}
