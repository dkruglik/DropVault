import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { AuthenticatedUser, NewSession, Role, SessionRepository } from '../application/ports.js';

export function toRole(value: string): Role {
  return value === 'admin' ? 'admin' : 'player';
}

export class PrismaSessionRepository implements SessionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findActive(tokenHash: string, now: Date): Promise<AuthenticatedUser | null> {
    const row = await this.prisma.session.findUnique({
      where: { tokenHash },
      select: { expiresAt: true, player: { select: { id: true, handle: true, displayName: true, role: true } } },
    });
    if (row === null || row.expiresAt <= now) return null;
    const { id, handle, displayName, role } = row.player;
    return { id, handle, displayName, role: toRole(role), sessionId: tokenHash };
  }

  async replace(previousTokenHash: string | null, next: NewSession): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (previousTokenHash !== null) await tx.session.deleteMany({ where: { tokenHash: previousTokenHash } });
      await tx.session.create({ data: next });
    });
  }

  async deleteOne(tokenHash: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { tokenHash } });
  }

  async deleteAllForPlayer(playerId: string): Promise<number> {
    const result = await this.prisma.session.deleteMany({ where: { playerId } });
    return result.count;
  }
}
