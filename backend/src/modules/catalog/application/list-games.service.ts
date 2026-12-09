import type { GameInfo, GameRepository } from './ports.js';

export class ListGamesService {
  constructor(private readonly games: GameRepository) {}

  list(): Promise<GameInfo[]> {
    return this.games.findAll();
  }
}
