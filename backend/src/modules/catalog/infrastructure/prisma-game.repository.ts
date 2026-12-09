import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { GameInfo, GameRepository } from '../application/ports.js';

export class PrismaGameRepository implements GameRepository {
  constructor(private readonly prisma: PrismaClient) {}

  findAll(): Promise<GameInfo[]> {
    return this.prisma.game.findMany({ select: { id: true, slug: true, name: true }, orderBy: { id: 'asc' } });
  }
}
