import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { PlayerCredentialRepository, PlayerCredentials } from '../application/ports.js';
import { toRole } from './prisma-session.repository.js';

export class PrismaPlayerCredentialRepository implements PlayerCredentialRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByHandle(handle: string): Promise<PlayerCredentials | null> {
    const row = await this.prisma.player.findUnique({
      where: { handle },
      select: { id: true, handle: true, displayName: true, role: true, passwordHash: true },
    });
    return row === null ? null : { ...row, role: toRole(row.role) };
  }
}
